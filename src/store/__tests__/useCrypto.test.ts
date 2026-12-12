import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import { resetDB, getDB, putRecord } from '@/shared/db/database';
import { useCrypto } from '@/store/useCrypto';
import { getCloudConfig, saveCloudConfig } from '@/services/CloudStorageService';
import { getContexts } from '@/services/ContextService';
import { clearMeta, encrypt } from '@/services/CryptoService';
import { installChromeStorageLocal } from '@/test/storageMock';
import type { CryptoMetadata } from '@/shared/types';
import { ContextType } from '@/shared/types';

async function clearAllStores(): Promise<void> {
  const db = await getDB();
  const storeNames = ['workspaces', 'categories', 'bookmarks', 'contexts', 'cryptoMetadata'] as const;
  const tx = db.transaction([...storeNames], 'readwrite');
  for (const name of storeNames) {
    await tx.objectStore(name).clear();
  }
  await tx.done;
}

function resetStoreState(): void {
  useCrypto.setState({
    passwordSet: false,
    unlocked: false,
    loading: false,
    needsReset: false,
    unlockModalOpen: false,
  });
}

beforeEach(async () => {
  resetDB();
  await getDB();
  await clearAllStores();
  resetStoreState();
});

afterAll(() => {
  resetDB();
});

describe('useCrypto — 密码校验（#4 安全回归）', () => {
  it('错误密码解锁抛错且不进入解锁态', async () => {
    await useCrypto.getState().setupMasterPassword('correct-password-123');
    useCrypto.setState({ unlocked: false }); // 模拟重锁

    await expect(
      useCrypto.getState().unlockWithPassword('wrong-password-xxx'),
    ).rejects.toThrow('密码错误');
    expect(useCrypto.getState().unlocked).toBe(false);
    expect(useCrypto.getState().loading).toBe(false);
  });

  it('正确密码解锁成功', async () => {
    await useCrypto.getState().setupMasterPassword('correct-password-123');
    useCrypto.setState({ unlocked: false });

    await useCrypto.getState().unlockWithPassword('correct-password-123');
    expect(useCrypto.getState().unlocked).toBe(true);
  });
});

describe('useCrypto — 旧版数据迁移（needsReset）', () => {
  it('检测到无 verifier 的旧 meta → needsReset=true', async () => {
    // 模拟升级前的旧版 meta（无 verifier）
    const legacyMeta: CryptoMetadata = {
      id: 'singleton',
      salt: 'b64salt==',
      iterations: 600_000,
      algorithm: 'AES-GCM-256',
      createdAt: 0,
    };
    await putRecord('cryptoMetadata', legacyMeta);

    await useCrypto.getState().checkStatus();
    expect(useCrypto.getState().passwordSet).toBe(true);
    expect(useCrypto.getState().needsReset).toBe(true);
  });

  it('resetPassword 后 needsReset=false 且新密码可解锁', async () => {
    await putRecord('cryptoMetadata', {
      id: 'singleton',
      salt: 'b64salt==',
      iterations: 600_000,
      algorithm: 'AES-GCM-256',
      createdAt: 0,
    });
    await useCrypto.getState().checkStatus();
    expect(useCrypto.getState().needsReset).toBe(true);

    await useCrypto.getState().resetPassword('brand-new-password');
    expect(useCrypto.getState().needsReset).toBe(false);
    expect(useCrypto.getState().passwordSet).toBe(true);

    useCrypto.setState({ unlocked: false });
    await useCrypto.getState().unlockWithPassword('brand-new-password');
    expect(useCrypto.getState().unlocked).toBe(true);
  });

  it('有 verifier 的正常 meta → needsReset=false', async () => {
    await useCrypto.getState().setupMasterPassword('normal-password-123');
    await useCrypto.getState().checkStatus();
    expect(useCrypto.getState().needsReset).toBe(false);
  });
});

describe('useCrypto — 修改主密码后云配置的可用性', () => {
  const webdavConfig = { webdavPreset: 'jianguoyun' as const, username: 'u@example.com', password: 'app-pwd' };
  const s3Config = { s3Preset: 'aliyun' as const, region: 'r', bucket: 'b', accessKeyId: 'ak', accessKeySecret: 'sk' };

  // session=派生密钥，local=云配置密文
  beforeEach(() => {
    const { local: session } = installChromeStorageLocal();
    const { local } = installChromeStorageLocal();
    (globalThis as Record<string, unknown>).chrome = { storage: { session, local } };
  });

  it('修改主密码 → 已保存的各服务商云配置仍可读取', async () => {
    await useCrypto.getState().setupMasterPassword('old-password-123');
    await saveCloudConfig('webdav', webdavConfig);
    await saveCloudConfig('s3', s3Config);

    await useCrypto.getState().changePassword('old-password-123', 'new-password-456');

    expect(await getCloudConfig('webdav')).toEqual(webdavConfig);
    expect(await getCloudConfig('s3')).toEqual(s3Config);
  });

  it('某个云配置早已解不开 → 不阻断改密：加密笔记与其余云配置均可用新密码读取', async () => {
    // s3 配置用另一主密码加密（如恢复过不同主密码的备份），当前密钥解不开
    await useCrypto.getState().setupMasterPassword('another-password-000');
    await saveCloudConfig('s3', s3Config);
    await clearMeta();
    await useCrypto.getState().setupMasterPassword('old-password-123');
    await saveCloudConfig('webdav', webdavConfig);
    const { encryptedData, iv } = await encrypt('机密');
    await putRecord('contexts', {
      id: 'ctx-1', bookmarkId: 'bm-1', type: ContextType.NOTE, title: '密钥', content: '',
      isEncrypted: true, encryptedData, iv, order: 0, createdAt: 1, updatedAt: 1,
    });

    await useCrypto.getState().changePassword('old-password-123', 'new-password-456');

    await useCrypto.getState().lockSession();
    await useCrypto.getState().unlockWithPassword('new-password-456');
    expect((await getContexts('bm-1'))[0]?.content).toBe('机密');
    expect(await getCloudConfig('webdav')).toEqual(webdavConfig);
  });
});
