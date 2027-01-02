// 设置页申请权限前检查一次，后台在每次读取凭据前独立复核。
export async function restrictCredentialStorage(): Promise<boolean> {
  try {
    const { local, session } = chrome.storage;
    for (const area of [local, session]) {
      const confirmation = area?.setAccessLevel?.({ accessLevel: 'TRUSTED_CONTEXTS' });
      if (typeof confirmation?.then !== 'function') return false;
      await confirmation;
    }
    return true;
  } catch {
    return false;
  }
}
