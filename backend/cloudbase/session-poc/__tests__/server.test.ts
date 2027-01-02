// @vitest-environment node
import { once } from 'node:events';
import { createServer, request, type IncomingMessage } from 'node:http';
import { text } from 'node:stream/consumers';
import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { StateStore } from '../../bff/store.mts';
import { devices } from '../../bff/devices.mts';
import { trialServer } from '../server.mts';

const extension = 'chrome-extension://abcdefghijklmnopabcdefghijklmnop';
const home = 'https://localhost:8080';
const start = {
  redirectUri: 'https://abcdefghijklmnopabcdefghijklmnop.chromiumapp.org/octane',
  state: 'A'.repeat(43),
  deviceId: 'c88da9a8-815f-4234-9bdf-3867df237535',
  challenge: 'VtX6czP210fbQsI5QH5dpMMvTHnzXQkrE0_TWkAtnFw',
};

async function setup(persistent = false) {
  const upstream = {
    check: vi.fn().mockResolvedValue('合成甲'),
    rotate: vi.fn().mockResolvedValue({ access: '新访问', refresh: '新刷新', sdkDevice: '网页设备' }),
    logout: vi.fn().mockResolvedValue(undefined), rpc: vi.fn(),
  };
  const provision = vi.fn().mockResolvedValue(Date.now() + 60_000);
  function durable() {
    const dir = mkdtempSync(join(tmpdir(), 'octane-http-'));
    const store = new StateStore(join(dir, 'db'), randomBytes(32), extension);
    onTestFinished(() => {
      store.close();
      rmSync(dir, { recursive: true, force: true });
    });
    const sessions = devices(store, {
      ...upstream,
      identity: vi.fn().mockResolvedValue({ sub: '合成甲', email: 'a@example.invalid' }),
      challenge: vi.fn().mockResolvedValue({ id: '服务端保管', seconds: 600 }),
      verify: vi.fn().mockResolvedValue(undefined),
    });
    return { store, sessions };
  }
  const server = trialServer({}, extension, 'https://example.invalid', '',
    persistent ? durable() : { ...upstream, enroll: provision });
  // 只在临时回环端口接入真实请求处理器，TLS 由浏览器实测覆盖。
  const loop = createServer((req, res) => server.emit('request', req, res)).listen(0, '127.0.0.1');
  onTestFinished(async () => { await loop[Symbol.asyncDispose](); });
  await once(loop, 'listening');
  const address = loop.address();
  if (!address || typeof address === 'string') throw new Error('未取得回环端口');
  const port = address.port;

  async function post(path: string, origin: string, data: object, cookie = '', session = '') {
    const body = JSON.stringify(data);
    const headers = {
      host: 'localhost:8080', origin, cookie,
      ...(session ? { authorization: 'Bearer ' + session } : {}),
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
  async function exchange() {
    const { bind, cookie } = await prepare();
    const callback = await post('/bind', home, bind, cookie);
    const grant = JSON.parse(callback.body);
    const response = await post('/exchange', extension, {
      ...grant, deviceId: start.deviceId, verifier: 'AQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQE',
    });
    return { callback, grant, response };
  }
  async function activate() {
    const { response } = await exchange();
    const { session } = JSON.parse(response.body);
    const saved = await post('/activate', extension, { deviceId: start.deviceId }, '', session);
    expect(saved.status).toBe(200);
    return session;
  }
  return { post, upstream, prepare, provision, exchange, activate };
}

describe('首方登录 — 请求边界', () => {
  async function deviceSession() {
    const { post, activate, upstream } = await setup(true);
    const session = await activate();
    const request = (path: string, data = {}) => post(path, extension, { deviceId: start.deviceId, ...data }, '', session);
    const verify = async () => {
      expect((await request('/challenge')).status).toBe(200);
      expect((await request('/verify', { code: '1'.repeat(6) })).status).toBe(200);
    };
    return { request, verify, upstream };
  }

  it('申请挑战 → 只能使用服务端地址，不能选邮箱或取得上游交易号', async () => {
    const { request } = await deviceSession();

    expect((await request('/challenge', { email: 'b@example.invalid' })).status).toBe(403);
    expect(JSON.parse((await request('/challenge')).body)).toEqual({ seconds: 600 });
  });

  it('客户端自行指定上游交易号 → 拒绝验码', async () => {
    const { request } = await deviceSession();
    await request('/challenge');

    expect((await request('/verify', { code: '1'.repeat(6), verification_id: '其他交易' })).status).toBe(403);
  });

  it('验码与授权分开 → 未验码不能确认，验码后须另行确认才能写入', async () => {
    const { request, verify, upstream } = await deviceSession();

    expect((await request('/confirm')).status).toBe(403);
    await verify();
    expect((await request('/write', { value: 'https://example.invalid/octane-p0' })).status).toBe(403);
    expect(upstream.rpc).not.toHaveBeenCalled();

    upstream.rpc.mockResolvedValue({ ok: true });
    expect((await request('/confirm')).status).toBe(200);
    expect((await request('/write', { value: 'https://example.invalid/octane-p0' })).status).toBe(200);
  });

  it('已确认的设备退出 → 后续读返回 401', async () => {
    const { request, verify, upstream } = await deviceSession();
    await verify();
    upstream.rpc.mockResolvedValue({ ok: true });
    expect((await request('/confirm')).status).toBe(200);

    expect((await request('/revoke')).status).toBe(200);
    expect((await request('/read')).status).toBe(401);
  });

  it('首方页面冒用扩展发起登录 → 拒绝交易', async () => {
    const { post } = await setup();

    const response = await post('/start', home, start);

    expect(response.status).toBe(403);
  });

  it('页面携带对应交易的安全 Cookie → 原扩展可凭短码取得设备会话', async () => {
    const { exchange, provision } = await setup();

    const { callback, grant, response } = await exchange();

    expect([callback.status, response.status]).toEqual([200, 200]);
    expect(callback.setCookie).toContain('Max-Age=0');
    expect(grant).toEqual({ code: expect.any(String), state: start.state, redirectUri: start.redirectUri });
    expect(JSON.parse(response.body)).toEqual({ session: expect.stringMatching(/^[\w-]{43}$/) });
    expect(provision).not.toHaveBeenCalled();
  });

  it('同一刷新请求重复送达 → 两次均成功且上游只轮换一次', async () => {
    const { post, upstream, provision, activate } = await setup();
    const session = await activate();
    expect(provision).toHaveBeenCalledTimes(1);
    upstream.rotate.mockClear();
    const refresh = { deviceId: start.deviceId, requestId: crypto.randomUUID() };
    for (let n = 0; n < 2; n++) {
      const rotated = await post('/refresh', extension, refresh, '', session);
      expect(rotated.status).toBe(200);
    }
    expect(upstream.rotate).toHaveBeenCalledTimes(1);
  });

  it.each([{}, { requestId: 'invalid' }])('刷新请求号缺失或无效 %j → 核验与轮换前拒绝', async fields => {
    const { post, activate, upstream } = await setup();
    const session = await activate();
    upstream.check.mockClear();
    upstream.rotate.mockClear();

    const denied = await post('/refresh', extension, { deviceId: start.deviceId, ...fields }, '', session);

    expect(denied.status).toBe(403);
    expect(upstream.check).not.toHaveBeenCalled();
    expect(upstream.rotate).not.toHaveBeenCalled();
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

  it('新服务实例收到原实例的已激活会话 → 明确要求重新认证', async () => {
    const first = await setup();
    const session = await first.activate();
    const { post, provision } = await setup();

    const denied = await post('/activate', extension, { deviceId: start.deviceId }, '', session);

    expect(denied.status).toBe(401);
    expect(provision).not.toHaveBeenCalled();
  });
});
