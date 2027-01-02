// @vitest-environment node
import { once } from 'node:events';
import { createServer, request, type IncomingMessage } from 'node:http';
import { text } from 'node:stream/consumers';
import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { trialServer } from '../server.mts';

const extension = 'chrome-extension://abcdefghijklmnopabcdefghijklmnop';
const home = 'https://localhost:8080';
const start = {
  redirectUri: 'https://abcdefghijklmnopabcdefghijklmnop.chromiumapp.org/octane',
  state: 'A'.repeat(43),
  deviceId: 'c88da9a8-815f-4234-9bdf-3867df237535',
  challenge: 'VtX6czP210fbQsI5QH5dpMMvTHnzXQkrE0_TWkAtnFw',
};

async function setup() {
  const upstream = {
    check: vi.fn().mockResolvedValue('合成甲'),
    rotate: vi.fn().mockResolvedValue({ access: '新访问', refresh: '新刷新', sdkDevice: '网页设备' }),
    logout: vi.fn().mockResolvedValue(undefined), rpc: vi.fn(),
  };
  const server = trialServer({}, extension, 'https://example.invalid', '', upstream, vi.fn());
  // 只在临时回环端口接入真实请求处理器，TLS 由浏览器实测覆盖。
  const loop = createServer((req, res) => server.emit('request', req, res)).listen(0, '127.0.0.1');
  onTestFinished(async () => { await loop[Symbol.asyncDispose](); });
  await once(loop, 'listening');
  const address = loop.address();
  if (!address || typeof address === 'string') throw new Error('未取得回环端口');
  const port = address.port;

  async function post(path: string, origin: string, data: object, cookie = '') {
    const body = JSON.stringify(data);
    const headers = {
      host: 'localhost:8080', origin, cookie,
      'content-type': 'application/json', 'content-length': Buffer.byteLength(body),
    };
    const req = request({ host: '127.0.0.1', port, method: 'POST', path, headers });
    req.end(body);
    const [res] = await once(req, 'response') as [IncomingMessage];
    const setCookie = res.headers['set-cookie']?.[0] ?? '';
    return { status: res.statusCode, body: await text(res), setCookie };
  }
  async function prepare() {
    const { tx } = JSON.parse((await post('/start', extension, start)).body);
    const { setCookie } = await post('/prepare', home, { tx });
    const [cookie, ...flags] = setCookie.split('; ');
    expect(cookie).toMatch(/^__Host-octane=[\w-]{43}$/);
    expect(flags).toEqual(expect.arrayContaining(['Secure', 'HttpOnly', 'SameSite=Strict', 'Path=/', 'Max-Age=120']));
    const bind = { tx, access: '访问', refresh: '刷新', sdkDevice: '网页设备' };
    return { bind, cookie };
  }
  return { post, upstream, prepare };
}

describe('首方登录 — 请求边界', () => {
  it('首方页面冒用扩展发起登录 → 拒绝交易', async () => {
    const { post } = await setup();

    const response = await post('/start', home, start);

    expect(response.status).toBe(403);
  });

  it('页面携带对应交易的安全 Cookie → 原扩展可凭短码取得设备会话', async () => {
    const { post, prepare } = await setup();
    const { bind, cookie } = await prepare();

    const callback = await post('/bind', home, bind, cookie);
    const grant = JSON.parse(callback.body);
    const response = await post('/exchange', extension, {
      ...grant, deviceId: start.deviceId, verifier: 'AQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQE',
    });

    expect([callback.status, response.status]).toEqual([200, 200]);
    expect(callback.setCookie).toContain('Max-Age=0');
    expect(grant).toEqual({ code: expect.any(String), state: start.state, redirectUri: start.redirectUri });
    expect(JSON.parse(response.body)).toEqual({ session: expect.stringMatching(/^[\w-]{43}$/) });
  });

  it('使用另一笔交易的 Cookie → 不尝试上游鉴权', async () => {
    const { post, prepare, upstream } = await setup();
    const { bind } = await prepare();
    const { cookie } = await prepare();

    const denied = await post('/bind', home, bind, cookie);

    expect(denied.status).toBe(403);
    expect(upstream.check).not.toHaveBeenCalled();
  });

  it.each([
    ['客户端附加账号归属', home, { accountId: '合成乙' }],
    ['扩展直接代替首方页面提交', extension, {}],
  ] as const)('%s → 拒绝整笔绑定', async (_, origin, fields) => {
    const { post, prepare, upstream } = await setup();
    const { bind, cookie } = await prepare();

    const denied = await post('/bind', origin, { ...bind, ...fields }, cookie);

    expect(denied.status).toBe(403);
    expect(upstream.check).not.toHaveBeenCalled();
  });

  it('同一交易与 Cookie 再次绑定 → 拒绝重放且不轮换第二次', async () => {
    const { post, prepare, upstream } = await setup();
    const { bind, cookie } = await prepare();

    const first = await post('/bind', home, bind, cookie);
    const replay = await post('/bind', home, bind, cookie);

    expect([first.status, replay.status]).toEqual([200, 403]);
    expect(upstream.rotate).toHaveBeenCalledTimes(1);
  });
});
