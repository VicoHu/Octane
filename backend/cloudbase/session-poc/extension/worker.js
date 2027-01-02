const local = chrome.storage.local;

async function restrictStorage() {
  try {
    const confirmation = local.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' });
    if (typeof confirmation?.then !== 'function') return false;
    await confirmation;
    return true;
  } catch {
    return false;
  }
}

const access = restrictStorage();

const base = 'https://localhost:8080';
const sample = 'https://example.invalid/octane-p0';
const encode = bytes => btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');

async function post(action, body, session) {
  const response = await fetch(base + '/' + action, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(session ? { Authorization: 'Bearer ' + session } : {}),
    },
    credentials: 'omit',
    redirect: 'error',
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) throw response.status;
  return response.status === 204 ? {} : response.json();
}

async function login(deviceId, redirectUri) {
  const state = encode(crypto.getRandomValues(new Uint8Array(32)));
  const verifier = encode(crypto.getRandomValues(new Uint8Array(32)));
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  const challenge = encode(new Uint8Array(hash));
  const { tx } = await post('start', { state, challenge, deviceId, redirectUri });
  if (typeof tx !== 'string' || !/^[\w-]{43}$/.test(tx)) return { ok: false, status: 0 };
  const callback = await chrome.identity.launchWebAuthFlow({ interactive: true, url: base + '/login#' + tx });
  const prefix = redirectUri + '?';
  if (!callback?.startsWith(prefix) || callback.includes('#')) return { ok: false, status: 403 };
  const params = new URLSearchParams(callback.slice(prefix.length));
  const code = params.get('code');
  if ([...params].length !== 2 || params.get('state') !== state || !code || !/^[\w-]{43}$/.test(code)) {
    return { ok: false, status: 403 };
  }
  const { session } = await post('exchange', { code, state, verifier, deviceId, redirectUri });
  if (typeof session !== 'string' || !/^[\w-]{43}$/.test(session)) return { ok: false, status: 0 };
  await local.set({ octaneP0Session: session, octaneP0Confirmed: false, octaneP0Pending: true });
  return activate(session, deviceId);
}

// 退出前独立记录拒绝状态，避免扩展存储写入失败后，重启又恢复旧授权。这里不保存凭据。
function logoutMarker(blocked) {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open('octane-p0-logout', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('flags');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      try {
        const reading = blocked === undefined;
        const tx = db.transaction('flags', reading ? 'readonly' : 'readwrite', { durability: 'strict' });
        const flags = tx.objectStore('flags');
        const request = reading ? flags.count('blocked') : blocked ? flags.put(true, 'blocked') : flags.delete('blocked');
        tx.oncomplete = () => resolve(reading && request.result !== 0);
        tx.onabort = () => reject(tx.error);
      } catch (error) {
        reject(error);
      } finally {
        db.close();
      }
    };
  });
}

let storageError;

async function clearSession() {
  storageError = true;
  await logoutMarker(true).catch(() => {});
  try {
    await local.remove(['octaneP0Session', 'octaneP0Confirmed', 'octaneP0Pending']);
  } catch {
    await local.set({ octaneP0Session: null, octaneP0Confirmed: false, octaneP0Pending: false });
  }
  await logoutMarker(false);
  storageError = false;
}

async function revoke() {
  let stored;
  try {
    stored = await local.get(['octaneP0Device', 'octaneP0Session']);
    if (!stored.octaneP0Session && !storageError) {
      return { ok: false, status: 401, localCleared: true, remoteRevoked: false };
    }
  } catch {
    // 取不到远程撤销凭据时，仍需停用并清理本机授权。
  }
  await clearSession().catch(() => {});
  const { octaneP0Session: session, octaneP0Device: deviceId } = stored ?? {};
  const result = session && deviceId && await post('revoke', { deviceId }, session).catch(() => null);
  const remoteRevoked = result?.ok === true;
  if (remoteRevoked && !storageError) return { ok: true };
  return { ok: false, localCleared: !storageError, remoteRevoked, storageError };
}

async function activate(session, deviceId) {
  const result = await post('activate', { deviceId }, session);
  if (result?.ok !== true) return { ok: false, status: 0 };
  await local.set({ octaneP0Pending: false });
  return { ok: true };
}

async function execute(action, code) {
  const storeSafe = await access;
  if (!storeSafe) {
    const blocked = { upgradeRequired: true, message: '请升级浏览器后再使用云登录和同步。本机资料仍可使用。' };
    return action === 'status' ? { ...blocked, signedIn: false, storeSafe } : { ...blocked, ok: false, status: 403 };
  }
  storageError ??= await logoutMarker().catch(() => true);
  if (action === 'revoke') return revoke();
  if (storageError) return { ok: false, signedIn: false, storageError: true };
  const stored = await local.get(['octaneP0Device', 'octaneP0Session', 'octaneP0Confirmed', 'octaneP0Pending']);
  const deviceId = stored.octaneP0Device ?? crypto.randomUUID();
  if (!stored.octaneP0Device) await local.set({ octaneP0Device: deviceId });
  const redirectUri = chrome.identity.getRedirectURL('octane');
  if (action === 'status') {
    return {
      origin: self.origin,
      id: chrome.runtime.id,
      redirectUri,
      deviceId,
      signedIn: storeSafe && !!stored.octaneP0Session && !stored.octaneP0Pending,
      pending: storeSafe && !!stored.octaneP0Session && !!stored.octaneP0Pending,
      storeSafe,
    };
  }
  if (stored.octaneP0Session && stored.octaneP0Pending) {
    if (action === 'login') return activate(stored.octaneP0Session, deviceId);
    return { ok: false, status: 401 };
  }
  if (action === 'login' && stored.octaneP0Session) return { ok: false, status: 409 };
  if (action === 'login') return login(deviceId, redirectUri);
  if (!['refresh', 'challenge', 'verify', 'confirm', 'read', 'write'].includes(action)) return { ok: false, status: 403 };
  const session = stored.octaneP0Session;
  if (!session) return { ok: false, status: 401 };
  if (['read', 'write'].includes(action) && stored.octaneP0Confirmed !== true) {
    return { ok: false, status: 403 };
  }
  const body = { deviceId };
  if (action === 'verify') {
    if (typeof code !== 'string' || !/^[0-9]{6}$/.test(code)) return { ok: false, status: 403 };
    body.code = code;
  }
  if (action === 'write') body.value = sample;
  if (action === 'refresh') body.requestId = crypto.randomUUID();
  let result;
  try {
    result = await post(action, body, session);
  } catch (error) {
    if (action !== 'refresh' || error === 409) throw error;
    await clearSession();
    return { ok: false, status: typeof error === 'number' ? error : 0, reauthenticate: true };
  }
  if (action === 'challenge') {
    const seconds = result?.seconds;
    return Number.isSafeInteger(seconds) && seconds > 0 && seconds <= 600
      ? { ok: true, seconds } : { ok: false, status: 0 };
  }
  if (action !== 'read' && result?.ok !== true) return { ok: false, status: 0 };
  if (action === 'confirm') await local.set({ octaneP0Confirmed: true });
  if (action !== 'read') return { ok: true };
  if (result.value !== null && result.value !== sample) return { ok: false, status: 0 };
  return { ok: true, value: result.value };
}

// 同一后台串行处理，避免前一次确认覆盖退出或换号后的授权状态。
let pending = Promise.resolve();
let refreshing;
globalThis.octaneTrial = (action, code) => {
  if (action === 'refresh' && refreshing) return refreshing;
  pending = pending.then(() => execute(action, code)).catch(async error => {
    if (error === 401 && action !== 'revoke') {
      await clearSession().catch(() => {});
      if (storageError) return { ok: false, storageError };
      return { ok: false, status: 401, reauthenticate: true };
    }
    if (storageError) return { ok: false, storageError, remoteRevoked: false };
    return { ok: false, status: typeof error === 'number' ? error : 0 };
  });
  if (action === 'login' || action === 'revoke') refreshing = undefined;
  if (action === 'refresh') {
    const current = pending;
    refreshing = current;
    current.then(() => { if (refreshing === current) refreshing = undefined; });
  }
  return pending;
};
