import { openDB, type DBSchema } from 'idb';
import { encryptWithKey, decryptWithKey } from '@/services/CryptoService';

async function sample(name: string, password: string, variant: 'X' | 'Y', previous?: {
  salt: string;
  verifier: { encryptedData: string; iv: string };
  encryptedData: string;
  iv: string;
}) {
  const salt = previous
    ? Uint8Array.from(atob(previous.salt), char => char.charCodeAt(0))
    : crypto.getRandomValues(new Uint8Array(16));
  const iterations = 600_000;
  const material = await crypto.subtle.importKey(
    'raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveKey'],
  );
  const key = await crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, material,
    { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'],
  );
  const marker = 'OCTANE_VERIFIER_V1';
  if (previous) {
    const { encryptedData, iv } = previous.verifier;
    if (await decryptWithKey(key, encryptedData, iv).catch(() => null) !== marker) {
      throw new Error('主密码验证失败');
    }
  }
  const verifier = previous?.verifier ?? await encryptWithKey(key, marker);
  const ciphertext = previous
    ? { encryptedData: previous.encryptedData, iv: previous.iv }
    : await encryptWithKey(key, '实验密文正文-111');
  return [
    { kind: 'workspace', id: 'w1', name: '工作区一', order: 0 },
    { kind: 'category', id: 'c1', workspaceId: 'w1', name: '分类一', order: 0 },
    { kind: 'bookmark', id: 'b1', workspaceId: 'w1', categoryId: 'c1', name, url: 'https://example.invalid/111/' + variant, order: 0 },
    { kind: 'task', id: 't1', workspaceId: 'w1', title: '合成待办', order: 0 },
    { kind: 'checklistItem', id: 'i1', taskId: 't1', title: '合成检查项', completed: false, order: 0 },
    {
      kind: 'encryptedContext', id: 'e1', bookmarkId: 'b1', title: '合成密文', order: 0,
      keyVersion: '1', algorithm: 'AES-GCM', iterations, salt: btoa(String.fromCharCode(...salt)), verifier, ...ciphertext,
    },
  ] as const;
}

type Identity = { envId: string; issuer: string; sub: string };
type Handle = { vaultId: string; epoch: number };
type Scope = 'B' | 'T' | 'E';
type Sample = Awaited<ReturnType<typeof sample>>;
type Operation = { opId: string; createdAt: number; scopes: Scope[]; actions: Sample[number][] };

interface VaultDB extends DBSchema {
  records: { key: 'sample'; value: { rows: Sample; revision: number } };
  syncState: { key: 'scopes'; value: Scope[] };
  outbox: { key: number; value: Operation; indexes: { opId: string } };
}

const registryName = 'octane-p0-registry';

function openRegistry() {
  return openDB(registryName, 1, {
    upgrade(database) {
      database.createObjectStore('vaults');
    },
  });
}

function openVault(vaultId: string) {
  return openDB<VaultDB>('octane-p0-' + vaultId, 1, {
    upgrade(database) {
      database.createObjectStore('records');
      database.createObjectStore('syncState');
      database.createObjectStore('outbox', { autoIncrement: true }).createIndex('opId', 'opId', { unique: true });
    },
  });
}

// 切换独占锁与业务共享锁互斥，注册表切换代号后旧页面不能再访问物理库。
export async function activateVault(identity: Identity | null) {
  const key = identity ? [identity.envId, identity.issuer, identity.sub] : 'local';
  const { vaultId, epoch } = await navigator.locks.request(registryName, async () => {
    const registry = await openRegistry();
    try {
      const tx = registry.transaction('vaults', 'readwrite');
      const active: Handle | undefined = await tx.store.get('active');
      const id: string = await tx.store.get(key) ?? crypto.randomUUID();
      const next = active?.vaultId === id ? active : { vaultId: id, epoch: (active?.epoch ?? 0) + 1 };
      await tx.store.put(id, key);
      await tx.store.put(next, 'active');
      await tx.done;
      return next;
    } finally {
      registry.close();
    }
  });

  function access<T>(work: (db: Awaited<ReturnType<typeof openVault>>) => Promise<T>) {
    return navigator.locks.request(registryName, { mode: 'shared' }, async () => {
      const registry = await openRegistry();
      const active: Handle | undefined = await registry.get('vaults', 'active');
      registry.close();
      if (active?.vaultId !== vaultId || active.epoch !== epoch) throw new Error('资料库已切换');
      const db = await openVault(vaultId);
      try {
        return await work(db);
      } finally {
        db.close();
      }
    });
  }

  return {
    vaultId,
    epoch,
    async read() {
      return access(async db => {
        const tx = db.transaction(['records', 'syncState', 'outbox']);
        const records = (await tx.objectStore('records').get('sample'))?.rows ?? [];
        const scopes = await tx.objectStore('syncState').get('scopes') ?? [];
        const outbox = await tx.objectStore('outbox').getAll();
        return { records, scopes, outbox };
      });
    },
    async confirm(requested: readonly Scope[]) {
      if (!identity) throw new Error('需要登录');
      const scopes = (['B', 'T', 'E'] as const).filter(scope => requested.includes(scope));
      if (!scopes.length || scopes.length !== requested.length || (scopes.includes('E') && !scopes.includes('B'))) {
        throw new Error('授权范围无效');
      }
      await access(async db => {
        const tx = db.transaction('syncState', 'readwrite');
        const current = await tx.store.get('scopes');
        if (current && current.join() !== scopes.join()) throw new Error('变更范围需重新预览');
        await Promise.all([tx.store.put(scopes, 'scopes'), tx.done]);
      });
    },
    async saveSample(name: string, password: string, variant: 'X' | 'Y' = 'X') {
      if (password.length < 12) throw new Error('主密码至少 12 个字符');
      const [previous, authorized] = await access(db => {
        const tx = db.transaction(['records', 'syncState']);
        return Promise.all([
          tx.objectStore('records').get('sample'),
          tx.objectStore('syncState').get('scopes'),
        ]);
      });
      const records = await sample(name, password, variant, previous?.rows[5]);
      await access(async db => {
        const tx = db.transaction(['syncState', 'records', 'outbox'], 'readwrite');
        try {
          const scopes = await tx.objectStore('syncState').get('scopes') ?? [];
          const store = tx.objectStore('records');
          const current = await store.get('sample');
          if (current?.revision !== previous?.revision) throw new Error('资料已更新，请重新读取');
          await store.put({ rows: records, revision: (current?.revision ?? 0) + 1 }, 'sample');
          if (authorized && authorized.join() === scopes.join()) {
            const [workspace, category, bookmark, task, item, context] = records;
            const actions = [
              workspace,
              ...(scopes.includes('B') ? [category, bookmark] : []),
              ...(scopes.includes('T') ? [task, item] : []),
              ...(scopes.includes('B') && scopes.includes('E') ? [context] : []),
            ];
            const operation = { opId: crypto.randomUUID(), createdAt: Date.now(), scopes, actions };
            await tx.objectStore('outbox').add(operation);
          }
          await tx.done;
        } catch (error) {
          // 同步异常不会自动回滚。请求失败则事务可能已由数据库中止。
          if (!tx.error) tx.abort();
          await tx.done.catch(() => undefined);
          throw error;
        }
      });
    },
  };
}
