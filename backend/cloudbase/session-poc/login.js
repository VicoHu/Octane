import cloudbase from '@cloudbase/js-sdk/app';
import { registerAuth } from '@cloudbase/js-sdk/auth';

// 由实验构建注入公开环境参数。仅放行官方 SDK 的登录、用户读取和用户退出。
registerAuth(cloudbase);
const storage = new Map();
let sdkDevice;
class Transport {
  post(options) { return this.request('POST', options); }
  get(options) { return this.request('GET', options); }
  async request(method, { url, body, headers }) {
    const u = new URL(url);
    const login = u.pathname === '/auth/v1/signin';
    if (u.origin !== 'https://' + ENV_ID + '.api.tcloudbasegateway.com' ||
      !(method === 'GET' ? u.pathname === '/auth/v1/user/me' : login || u.pathname === '/auth/v1/user/signout')) {
      throw new Error('未允许的认证请求');
    }
    if (login) sdkDevice = new Headers(headers).get('x-device-id');
    const res = await fetch(url, {
      method, headers, body: method === 'POST' ? body : undefined,
      redirect: 'error', credentials: 'omit', signal: AbortSignal.timeout(12_000),
    });
    if (!res.ok) throw new Error('认证失败');
    return { statusCode: res.status, data: await res.json() };
  }
}

cloudbase.useAdapters({
  runtime: 'worker', isMatch: () => true,
  genAdapter: () => ({
    root: globalThis, reqClass: Transport, wsClass: WebSocket, primaryStorage: 'none',
    localStorage: {
      mode: 'sync', getItem: k => storage.get(k) ?? null, setItem: (k, v) => storage.set(k, v),
      removeItem: k => storage.delete(k), clear: () => storage.clear(),
    },
  }),
});

const tx = location.hash.slice(1);
history.replaceState(null, '', '/login');
const button = document.querySelector('#login');
const status = document.querySelector('[role=status]');
const post = async (path, data) => {
  const res = await fetch(path, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ tx, ...data }), redirect: 'error', credentials: 'same-origin',
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error('交易失效');
  return res.json();
};
post('/prepare', {}).then(() => { button.disabled = false; })
  .catch(() => { status.textContent = '请从实验扩展重新开始。'; });

button.onclick = async () => {
  button.disabled = true;
  const secret = document.querySelector('#secret');
  const username = document.querySelector('#user').value;
  try {
    if (!/^octp0[a-f0-9]{16}(?:@example\.invalid)?$/.test(username)) throw new Error('仅限合成账号');
    const app = cloudbase.init({
      env: ENV_ID, accessKey: PUBLIC_KEY, region: 'ap-shanghai',
      endPointMode: 'GATEWAY', persistence: 'none', auth: { detectSessionInUrl: false },
    });
    const identity = username.includes('@') ? { email: username } : { username };
    const result = await app.auth.signInWithPassword({ ...identity, password: secret.value });
    secret.value = '';
    const session = (await app.auth.getSession()).data?.session;
    if (result.error || !session || !sdkDevice) throw new Error('登录失败');
    const { redirectUri, code, state } = await post('/bind', {
      access: session.access_token, refresh: session.refresh_token, sdkDevice,
    });
    if (redirectUri !== CALLBACK) throw new Error('回调地址不符');
    location.replace(redirectUri + '?' + new URLSearchParams({ code, state }));
  } catch {
    status.textContent = '登录未完成，请关闭窗口后重新发起。';
  } finally {
    secret.value = '';
    storage.clear();
  }
};
