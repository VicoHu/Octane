import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import { exportAllData, getAll, getDB, putRecord, resetDB } from '@/shared/db/database';
import { applyImport, applyShareImport } from '@/services/BackupService';
import {
  clearMeta,
  decrypt,
  encrypt,
  getPinConfig,
  hasPinEnvelope,
  isPinEnabled,
  lock,
  setTestKey,
  setupPassword,
  setupPin,
  unlock,
  unlockWithPin,
} from '@/services/CryptoService';
import type { BackupData, Context } from '@/shared/types';
import { ContextType } from '@/shared/types';

const PASSWORD = 'master-password-123';
const STORES = ['workspaces', 'categories', 'bookmarks', 'contexts', 'pinnedTabs', 'cryptoMetadata'] as const;

// chrome.storage 内存 mock：session=派生密钥/会话信封，local=持久信封/失败计数
let sessionStore: Record<string, unknown>;
let localStore: Record<string, unknown>;

function installChromeStorage(): void {
  const makeStorage = (store: Record<string, unknown>) => ({
    get: async (keys: string[]) => Object.fromEntries(keys.filter((k) => k in store).map((k) => [k, store[k]])),
    set: async (data: Record<string, unknown>) => { Object.assign(store, data); },
    remove: async (keys: string[]) => { for (const k of keys) delete store[k]; },
  });
  sessionStore = {};
  localStore = {};
  (globalThis as Record<string, unknown>).chrome = {
    storage: { session: makeStorage(sessionStore), local: makeStorage(localStore) },
  };
}

async function clearStores(): Promise<void> {
  const db = await getDB();
  const tx = db.transaction([...STORES], 'readwrite');
  for (const s of STORES) await tx.objectStore(s).clear();
  await tx.done;
}

/** 写入一条用当前派生密钥加密的上下文，供恢复后验证「解锁拿到的是正确密钥」 */
async function seedEncryptedContext(plaintext: string): Promise<void> {
  const { encryptedData, iv } = await encrypt(plaintext);
  await putRecord('workspaces', { id: 'ws-1', name: '工作', icon: '📁', createdAt: 1, order: 0 });
  await putRecord('categories', { id: 'cat-1', workspaceId: 'ws-1', name: '工具', icon: '📂', order: 0, createdAt: 1 });
  await putRecord('bookmarks', {
    id: 'bm-1', workspaceId: 'ws-1', categoryId: 'cat-1', name: 'A', url: 'https://a.com', description: '',
    faviconUrl: '', contextCount: 1, hasEncryptedContext: true, order: 0, createdAt: 1, updatedAt: 1, tags: [],
  });
  await putRecord('contexts', {
    id: 'ctx-1', bookmarkId: 'bm-1', type: ContextType.NOTE, title: '密钥', content: '',
    isEncrypted: true, encryptedData, iv, order: 0, createdAt: 1, updatedAt: 1,
  });
}

/** 导出备份并走一遍 JSON 序列化（等价于上传云端再下载） */
async function takeBackup(): Promise<BackupData> {
  return JSON.parse(JSON.stringify(await exportAllData())) as BackupData;
}

async function readSeededContext(): Promise<string> {
  const ctx = (await getAll<Context>('contexts'))[0]!;
  return decrypt(ctx.encryptedData!, ctx.iv!);
}

beforeEach(async () => {
  resetDB();
  setTestKey(null);
  await clearStores();
  installChromeStorage();
});

afterAll(() => {
  resetDB();
  delete (globalThis as Record<string, unknown>).chrome;
});

describe('applyImport — 恢复备份后本机快速解锁 PIN 的去留', () => {
  it('备份早于 PIN 设置 → 恢复后原 4 位 PIN 仍可解锁并解密数据', async () => {
    await setupPassword(PASSWORD);
    await seedEncryptedContext('机密');
    const backup = await takeBackup();
    await setupPin('1234', 'digits-4', false);

    await applyImport(backup);

    expect(await hasPinEnvelope()).toBe(true);
    expect(await unlockWithPin('1234')).toBe(true);
    expect(await readSeededContext()).toBe('机密');
  });

  it('备份含旧 PIN 配置（之后改过 PIN 并开启重启保持）→ 恢复后以本机当前 PIN 为准', async () => {
    await setupPassword(PASSWORD);
    await seedEncryptedContext('机密');
    await setupPin('1111', 'digits-4', false);
    const backup = await takeBackup();
    await setupPin('222222', 'digits-6', true);

    await applyImport(backup);

    expect(await getPinConfig()).toMatchObject({ format: 'digits-6', persistEnvelope: true });
    expect(await unlockWithPin('222222')).toBe(true);
    expect(await readSeededContext()).toBe('机密');
  });

  it('备份来自不同主密码 → PIN 停用并擦除信封，主密码可解锁', async () => {
    // 另一台设备：不同主密码 + 自己的 PIN
    await setupPassword('other-device-password');
    await seedEncryptedContext('他机机密');
    await setupPin('9999', 'digits-4', true);
    const backup = await takeBackup();
    // 本机
    await clearMeta();
    installChromeStorage();
    await setupPassword(PASSWORD);
    await setupPin('1234', 'digits-4', true);

    await applyImport(backup);

    expect(await isPinEnabled()).toBe(false);
    expect(localStore['octane-pin-envelope']).toBeUndefined();
    expect(await unlock('other-device-password')).toBe(true);
    expect(await readSeededContext()).toBe('他机机密');
  });

  it('备份不含加密元数据 → 本机主密码与 PIN 均不受影响', async () => {
    const backup = await takeBackup();
    await setupPassword(PASSWORD);
    await setupPin('1234', 'digits-4', false);

    await applyImport(backup);

    expect(await unlockWithPin('1234')).toBe(true);
  });
});

describe('applyShareImport — 分享包不影响接收方快速解锁 PIN', () => {
  const selection = { workspaceIds: ['ws-1'], categoryIds: [] };

  it('同一主密码的分享包不含 PIN → 接收方 PIN 仍可解锁', async () => {
    await setupPassword(PASSWORD);
    await seedEncryptedContext('机密');
    const share = await takeBackup();
    await setupPin('1234', 'digits-4', false);

    await applyShareImport(share, selection);
    await lock();

    expect(await unlockWithPin('1234')).toBe(true);
  });

  it('接收方未设主密码 → 不采纳发送方的 PIN 配置', async () => {
    await setupPassword(PASSWORD);
    await seedEncryptedContext('机密');
    await setupPin('1234', 'digits-4', false);
    const share = await takeBackup();
    await clearStores();
    installChromeStorage();

    await applyShareImport(share, selection);

    expect(await isPinEnabled()).toBe(false);
    expect(await unlock(PASSWORD)).toBe(true);
  });
});
