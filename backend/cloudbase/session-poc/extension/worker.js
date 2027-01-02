const local = chrome.storage.local;

async function restrictStorage() {
  try {
    await local.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' });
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
  if (typeof session !== 'string' || !session.trim()) return { ok: false, status: 0 };
  await local.set({ octaneP0Session: session, octaneP0Confirmed: false });
  return { ok: true };
}

async function execute(action) {
  const storeSafe = await access;
  const stored = await local.get(['octaneP0Device', 'octaneP0Session', 'octaneP0Confirmed']);
  const deviceId = stored.octaneP0Device ?? crypto.randomUUID();
  if (!stored.octaneP0Device) await local.set({ octaneP0Device: deviceId });
  const redirectUri = chrome.identity.getRedirectURL('octane');
  if (action === 'status') {
    return {
      origin: self.origin,
      id: chrome.runtime.id,
      redirectUri,
      deviceId,
      signedIn: storeSafe && !!stored.octaneP0Session,
      storeSafe,
    };
  }
  if (!storeSafe) return { ok: false, status: 403 };
  if (action === 'login' && stored.octaneP0Session) return { ok: false, status: 409 };
  if (action === 'login') return login(deviceId, redirectUri);
  if (!['refresh', 'confirm', 'read', 'write', 'revoke'].includes(action)) return { ok: false, status: 403 };
  const session = stored.octaneP0Session;
  if (!session) return { ok: false, status: 401 };
  if (['read', 'write'].includes(action) && stored.octaneP0Confirmed !== true) {
    return { ok: false, status: 403 };
  }
  const clearSession = () => local.remove(['octaneP0Session', 'octaneP0Confirmed']);
  if (action === 'revoke') await clearSession();
  const body = action === 'write' ? { deviceId, value: sample } : { deviceId };
  let result;
  try {
    result = await post(action, body, session);
  } catch (error) {
    if (action !== 'refresh') throw error;
    await clearSession();
    return { ok: false, status: typeof error === 'number' ? error : 0, reauthenticate: true };
  }
  if (action === 'confirm') await local.set({ octaneP0Confirmed: true });
  if (action !== 'read') return { ok: true };
  if (result.value !== null && result.value !== sample) return { ok: false, status: 0 };
  return { ok: true, value: result.value };
}

// 同一后台串行处理，避免前一次确认覆盖退出或换号后的授权状态。
let pending = Promise.resolve();
let refreshing;
globalThis.octaneTrial = action => {
  if (action === 'refresh' && refreshing) return refreshing;
  pending = pending.then(() => execute(action)).catch(error => ({
    ok: false,
    status: typeof error === 'number' ? error : 0,
  }));
  if (action === 'login' || action === 'revoke') refreshing = undefined;
  if (action === 'refresh') {
    const current = pending;
    refreshing = current;
    current.then(() => { if (refreshing === current) refreshing = undefined; });
  }
  return pending;
};
