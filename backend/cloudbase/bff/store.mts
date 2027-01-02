import { createCipheriv, createDecipheriv, createHash, createSecretKey, randomBytes, randomInt } from 'node:crypto';
import { closeSync, lstatSync, openSync, type Stats } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

type Row = { id: string; version: number; expiresAt: number; sealed: Uint8Array };

// 目录由服务账户预建。Windows 权限由部署时的目录 ACL 控制，不能从 mode 推断。
function checkPath(path: string) {
  if (!path || path === ':memory:' || path.startsWith('file:') || /^[\\/]{2}/.test(path)) {
    throw new Error('状态存储须指定本机文件路径');
  }
  const restricted = (item: Stats) => process.platform === 'win32' ||
    (item.uid === process.getuid?.() && (item.mode & 0o077) === 0);
  const directory = lstatSync(dirname(path));
  const file = lstatSync(path, { throwIfNoEntry: false });
  if (!directory.isDirectory() || !restricted(directory) ||
      (file && (!file.isFile() || file.nlink !== 1 || !restricted(file)))) {
    throw new Error('状态文件和目录必须受限');
  }
  if (!file) closeSync(openSync(path, 'a', 0o600));
}

export class StateStore {
  readonly #db: DatabaseSync;
  readonly #key;
  readonly #scope: string;

  constructor(path: string, key: Uint8Array, namespace: string) {
    if (key.byteLength !== 32) throw new Error('状态密钥须为 32 字节');
    checkPath(path);
    this.#key = createSecretKey(key);
    this.#scope = createHash('sha256').update(namespace).digest('hex');
    this.#db = new DatabaseSync(path, { timeout: 5000 });
    try {
      this.#db.exec(`
        CREATE TABLE IF NOT EXISTS states (
          scope TEXT NOT NULL, id TEXT NOT NULL, version INTEGER NOT NULL,
          expiresAt INTEGER NOT NULL, sealed BLOB NOT NULL,
          PRIMARY KEY (scope, id)
        ) STRICT, WITHOUT ROWID;
        CREATE INDEX IF NOT EXISTS expiry ON states(scope, expiresAt);
      `);
      this.#write(() => {
        // 空串排在所有摘要之前，保留为命名空间密钥校验记录，防止重启后混写。
        const first = this.#db.prepare('SELECT * FROM states WHERE scope = ? ORDER BY id LIMIT 1')
          .get(this.#scope) as Row | undefined;
        if (!first) this.#save('', {}, Number.MAX_SAFE_INTEGER, 0);
        else if (first.id !== '') throw new Error('缺少状态密钥校验记录');
        else this.#open(first);
      });
    } catch (error) {
      this.#db.close();
      throw error;
    }
  }

  #hash(id: string) {
    return createHash('sha256').update(this.#scope).update(id).digest('hex');
  }

  #aad(id: string, version: number, expiresAt: number) {
    return Buffer.from(JSON.stringify([this.#scope, id, version, expiresAt]));
  }

  #open<T>({ id, version, expiresAt, sealed }: Row) {
    try {
      const cipher = createDecipheriv('aes-256-gcm', this.#key, sealed.subarray(0, 12), { authTagLength: 16 });
      cipher.setAAD(this.#aad(id, version, expiresAt));
      cipher.setAuthTag(sealed.subarray(12, 28));
      const data = Buffer.concat([cipher.update(sealed.subarray(28)), cipher.final()]);
      return { value: JSON.parse(data.toString('utf8')) as T, version, expiresAt };
    } catch {
      throw new Error('状态认证失败');
    }
  }

  get<T>(id: string) {
    const row = this.#db.prepare('SELECT * FROM states WHERE scope = ? AND id = ?')
      .get(this.#scope, this.#hash(id)) as Row | undefined;
    if (!row) return;
    const entry = this.#open<T>(row);
    if (entry.expiresAt > Date.now()) return entry;
  }

  #write<T>(change: () => T) {
    this.#db.exec('BEGIN IMMEDIATE');
    try {
      const result = change();
      this.#db.exec('COMMIT');
      return result;
    } catch (error) {
      if (this.#db.isTransaction) this.#db.exec('ROLLBACK');
      throw error;
    }
  }

  #save(hash: string, value: object, expiresAt: number, version = randomInt(1, 2 ** 48)) {
    if (!Number.isSafeInteger(expiresAt) || expiresAt <= Date.now()) return false;
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', this.#key, iv);
    cipher.setAAD(this.#aad(hash, version, expiresAt));
    const data = Buffer.concat([cipher.update(JSON.stringify(value)), cipher.final()]);
    const sealed = Buffer.concat([iv, cipher.getAuthTag(), data]);
    const { changes } = this.#db.prepare('INSERT OR REPLACE INTO states VALUES (?, ?, ?, ?, ?)')
      .run(this.#scope, hash, version, expiresAt, sealed);
    if (changes !== 1) throw new Error('状态写入失败');
    return true;
  }

  #delete(hash: string) {
    const { changes } = this.#db.prepare('DELETE FROM states WHERE scope = ? AND id = ?').run(this.#scope, hash);
    if (changes !== 1) throw new Error('状态删除失败');
  }

  // 只在事务提交后交付到期状态，两个实例不能重复处理同一份凭据。
  collectExpired() {
    return this.#write(() => {
      const expired = this.#db.prepare('SELECT * FROM states WHERE scope = ? AND expiresAt <= ? LIMIT 16')
        .all(this.#scope, Date.now()) as Row[];
      return expired.map(row => {
        const item = this.#open(row);
        this.#delete(row.id);
        return item.value;
      });
    });
  }

  create(id: string, value: object, expiresAt: number) {
    return this.#write(() => {
      if (this.get(id)) return false;
      return this.#save(this.#hash(id), value, expiresAt);
    });
  }

  replace(id: string, version: number, value: object, expiresAt: number) {
    return this.#write(() => {
      const current = this.get(id);
      if (!current || current.version !== version) return false;
      // 同一记录成功替换后版本固定加一，调用方可据此继续设备事务。
      return this.#save(this.#hash(id), value, expiresAt, version + 1);
    });
  }

  // 同时核对预留和旧会话版本，避免退出撞上两次单独提交之间的空档。
  activate(pending: string, version: number, active: string, previous: number | undefined, expiresAt: number) {
    return this.#write(() => {
      const source = this.get<object>(pending);
      if (source?.version !== version || this.get(active)?.version !== previous) return false;
      if (!this.#save(this.#hash(active), source.value, expiresAt)) return false;
      this.#delete(this.#hash(pending));
      return true;
    });
  }

  take<T>(id: string, version: number): T | undefined {
    return this.#write(() => {
      const current = this.get<T>(id);
      if (!current || current.version !== version) return;
      this.#delete(this.#hash(id));
      return current.value;
    });
  }

  close() {
    if (this.#db.isOpen) this.#db.close();
  }
}
