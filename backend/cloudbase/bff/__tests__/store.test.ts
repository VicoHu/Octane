// @vitest-environment node
import { execFile } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { linkSync, mkdtempDisposableSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { promisify } from 'node:util';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { StateStore } from '../store.mts';

describe('StateStore — 本机受控入口的持久状态', () => {
  let directory: ReturnType<typeof mkdtempDisposableSync>;
  let path: string;
  let key: Uint8Array;
  let expiresAt: number;
  const stores: StateStore[] = [];
  const id = '合成设备会话标识';
  const value = { refresh: '合成的轮换凭据', confirmed: false };

  function open(namespace = '会话', secret = key) {
    const store = new StateStore(path, secret, namespace);
    stores.push(store);
    return store;
  }

  // 只在存储边界注入故障，结果始终由 StateStore 的公开接口核实。
  function inject(sql: string, ...params: number[]) {
    const db = new DatabaseSync(path);
    try {
      db.prepare(sql).run(...params);
    } finally {
      db.close();
    }
  }

  beforeEach(() => {
    directory = mkdtempDisposableSync(join(tmpdir(), 'octane-state-'));
    path = join(directory.path, 'state.db');
    key = randomBytes(32);
    expiresAt = Date.now() + 60_000;
  });

  afterEach(() => {
    vi.restoreAllMocks();
    for (const store of stores.splice(0)) store.close();
    directory.remove();
  });

  it('重启后用原密钥恢复状态，文件中没有明文标识、凭据和密钥', () => {
    const store = open();
    expect(store.create(id, value, expiresAt)).toBe(true);
    const before = store.get<typeof value>(id);
    store.close();

    const bytes = readFileSync(path);
    for (const secret of [id, value.refresh, key]) expect(bytes.includes(secret)).toBe(false);
    expect(before).toEqual({ value, expiresAt, version: expect.any(Number) });
    expect(open().get(id)).toEqual(before);
  });

  it('同名空间的重复登记保留原状态，另一个空间可独立登记', () => {
    const store = open();
    store.create(id, value, expiresAt);

    expect(open().create(id, {}, expiresAt)).toBe(false);
    expect(open('登录交易', randomBytes(32)).create(id, {}, expiresAt)).toBe(true);
    expect(store.get(id)?.value).toEqual(value);
  });

  it('到期瞬间失效，回收后同名重建获得新版本', () => {
    const store = open();
    store.create(id, value, expiresAt);
    const before = store.get(id)!;

    const clock = vi.spyOn(Date, 'now').mockReturnValue(expiresAt);
    expect(store.get(id)).toBeUndefined();
    expect(store.create(id, {}, expiresAt)).toBe(false);
    expect(store.collectExpired()).toEqual([value]);
    clock.mockReturnValue(expiresAt - 1);
    expect(store.get(id)).toBeUndefined();
    expect(store.create(id, {}, expiresAt + 100)).toBe(true);
    expect(store.get(id)!.version).not.toBe(before.version);
  });

  it('两端都读过同一版本时，只有首次刷新可提交，过期后不能续写', () => {
    const a = open();
    const b = open();
    a.create(id, value, expiresAt);
    const version = b.get(id)!.version;

    expect(a.replace(id, version, {}, expiresAt - 120_000)).toBe(false);
    expect(a.replace(id, version, { confirmed: true }, expiresAt + 100)).toBe(true);
    expect(b.replace(id, version, value, expiresAt)).toBe(false);
    const updated = b.get(id)!;
    expect(updated).toEqual({ value: { confirmed: true }, expiresAt: expiresAt + 100, version: version + 1 });
    vi.spyOn(Date, 'now').mockReturnValue(expiresAt + 100);
    expect(a.replace(id, updated.version, value, expiresAt + 200)).toBe(false);
  });

  it('两进程争用同一文件，按版本提交和一次性消费都只有一端成功', async () => {
    const store = open('交易', Buffer.alloc(32, 7));
    store.create(id, value, expiresAt);
    const run = async (op: 'replace' | 'take', version: number) => {
      const { stdout } = await promisify(execFile)(process.execPath, [
        '--input-type=module', '-e', `
          import { StateStore } from '${new URL('../store.mts', import.meta.url).href}';
          const store = new StateStore(process.argv[1], Buffer.alloc(32, 7), '交易');
          const ok = process.argv[2] === 'replace'
            ? store.replace(process.argv[3], ${version}, { ready: true }, ${expiresAt})
            : store.take(process.argv[3], ${version})?.ready === true;
          store.close();
          process.stdout.write(String(ok));
        `, path, op, id,
      ], { windowsHide: true, timeout: 10_000 });
      return stdout;
    };

    for (const op of ['replace', 'take'] as const) {
      const { version } = store.get(id)!;
      const results = await Promise.allSettled([run(op, version), run(op, version)]);
      expect(results).toContainEqual({ status: 'fulfilled', value: 'true' });
      expect(results).toContainEqual({ status: 'fulfilled', value: 'false' });
    }
    expect(store.get(id)).toBeUndefined();
  });

  it('忽略过期和旧版本消费，不能取走同名重建的记录', () => {
    const store = open();
    store.create(id, value, expiresAt);
    const { version } = store.get(id)!;

    vi.spyOn(Date, 'now').mockReturnValue(expiresAt);
    expect(store.take(id, version)).toBeUndefined();
    expect(store.create(id, {}, expiresAt + 100)).toBe(true);
    expect(store.take(id, version)).toBeUndefined();
    expect(store.replace(id, version, value, expiresAt + 200)).toBe(false);
    expect(store.get(id)?.value).toEqual({});
  });

  it('密钥长度错误时拒绝打开存储', () => {
    expect(() => open('会话', randomBytes(31))).toThrow('密钥');
    expect(() => open('会话', randomBytes(33))).toThrow('密钥');
  });

  it('以错误密钥重启时拒绝混写，换回正确密钥仍能恢复原状态', () => {
    const store = open();
    store.create(id, value, expiresAt);
    store.close();

    expect(() => open('会话', randomBytes(32))).toThrow('状态认证失败');
    expect(open().get(id)?.value).toEqual(value);
  });

  it('发现数据库文件被硬链接到其他位置时拒绝继续写入', () => {
    open().close();
    linkSync(path, join(directory.path, 'alias.db'));

    expect(() => open()).toThrow('受限');
  });

  it('未指定持久文件时拒绝启动，避免退化为临时存储', () => {
    expect(() => new StateStore('', key, '会话')).toThrow('本机文件路径');
    expect(() => new StateStore(':memory:', key, '会话')).toThrow('本机文件路径');
  });

  it('数据库未完成删除时不交付记录，故障解除后只能消费一次', () => {
    const store = open();
    store.create(id, value, expiresAt);
    const { version } = store.get(id)!;
    inject('CREATE TRIGGER hold BEFORE DELETE ON states BEGIN SELECT RAISE(IGNORE); END');

    expect(() => store.take(id, version)).toThrow('状态删除失败');
    inject('DROP TRIGGER hold');
    expect(store.take(id, version)).toEqual(value);
    expect(store.take(id, version)).toBeUndefined();
  });

  it('无法写入轮换结果时抛错，保留原状态供事务恢复', () => {
    const store = open();
    store.create(id, value, expiresAt);
    const before = store.get(id)!;
    inject('CREATE TRIGGER hold BEFORE INSERT ON states BEGIN SELECT RAISE(IGNORE); END');

    expect(() => store.replace(id, before.version, {}, expiresAt)).toThrow('状态写入失败');
    expect(store.get(id)).toEqual(before);
  });

  it('截止时间被改成过去时拒绝清理，同批回收也要回滚', () => {
    const store = open();
    store.create('待回收', {}, expiresAt - 100);
    store.create(id, value, expiresAt + 100);
    inject('UPDATE states SET expiresAt = ? WHERE expiresAt = ?', expiresAt, expiresAt + 100);

    const clock = vi.spyOn(Date, 'now').mockReturnValue(expiresAt);
    expect(() => store.get(id)).toThrow('状态认证失败');
    expect(() => store.collectExpired()).toThrow('状态认证失败');
    inject('UPDATE states SET expiresAt = ? WHERE expiresAt = ?', expiresAt + 100, expiresAt);
    clock.mockRestore();
    expect(store.get(id)?.value).toEqual(value);
    expect(store.get('待回收')?.value).toEqual({});
  });

  it('版本被改动时拒绝消费和替换，恢复版本后仍可读取', () => {
    const store = open();
    store.create(id, value, expiresAt);
    const { version } = store.get(id)!;
    inject('UPDATE states SET version = version + 1 WHERE expiresAt = ?', expiresAt);

    expect(() => store.take(id, version + 1)).toThrow('状态认证失败');
    expect(() => store.replace(id, version + 1, {}, expiresAt)).toThrow('状态认证失败');
    inject('UPDATE states SET version = ? WHERE expiresAt = ?', version, expiresAt);
    expect(store.get(id)?.value).toEqual(value);
  });

  it('整条密文及元数据被移到另一个标识下时拒绝读取', () => {
    const store = open();
    store.create(id, value, expiresAt);
    store.create('另一个会话', {}, expiresAt + 100);
    inject(`UPDATE states SET (sealed, version, expiresAt) =
      (SELECT sealed, version, expiresAt FROM states WHERE expiresAt = ?) WHERE expiresAt = ?`,
      expiresAt, expiresAt + 100);

    expect(() => store.get('另一个会话')).toThrow('状态认证失败');
    expect(store.get(id)?.value).toEqual(value);
  });
});
