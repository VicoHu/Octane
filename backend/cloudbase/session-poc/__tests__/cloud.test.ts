// @vitest-environment node
import { generateKeyPairSync, sign } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cloudApi } from '../cloud.mts';

const env = 'octane-test-abc';
const base = 'https://' + env + '.api.tcloudbasegateway.com';

const sub = 'octp0aaaaaaaaaaaaaaaa';
const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });

function identity(response: object = { sub }, accounts = [sub], grants?: Parameters<typeof cloudApi>[2]) {
  const key = { ...publicKey.export({ format: 'jwk' }), kid: 'test' };
  const net = vi.fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json({ issuer: base, jwks_uri: base + '/auth/v1/certs' }))
    .mockResolvedValueOnce(Response.json({ keys: [key] }))
    .mockResolvedValueOnce(Response.json(response));
  vi.stubGlobal('fetch', net);
  return cloudApi(env, accounts, grants);
}

function issue(claims = {}) {
  const encode = (part: object) => Buffer.from(JSON.stringify(part)).toString('base64url');
  const header = encode({ alg: 'RS256', kid: 'test' });
  const payload = encode({
    sub, role: 'authenticated', iss: base, aud: env, exp: Math.floor(Date.now() / 1000) + 600, ...claims,
  });
  const message = header + '.' + payload;
  const signature = sign('RSA-SHA256', Buffer.from(message), privateKey).toString('base64url');
  return { access: message + '.' + signature, refresh: '合成刷新', sdkDevice: '网页设备' };
}

afterEach(() => { vi.unstubAllGlobals(); });

describe('服务端验证合成用户的身份', () => {
  it('签名、主体、在线检查和合成名单一致才接受', async () => {
    const api = await identity();
    await expect(api.check(issue())).resolves.toBe(sub);
  });

  it.each([
    { iss: 'https://example.invalid' }, { aud: '其他环境' }, { sub: 'anon' },
    { role: 'anon' }, { exp: Math.floor(Date.now() / 1000) }, { nbf: Math.floor(Date.now() / 1000) + 600 },
  ])('验签通过但声明不符 → 拒绝 %j', async claims => {
    const api = await identity();
    await expect(api.check(issue(claims))).rejects.toThrow('身份无效');
  });

  it('签名与声明不匹配 → 验签失败', async () => {
    const api = await identity();
    const token = issue();
    token.access = token.access.slice(0, token.access.lastIndexOf('.') + 1) + 'AAAA';
    await expect(api.check(token)).rejects.toThrow('验签失败');
  });

  it('在线响应与本地签名主体不同 → 不建立会话', async () => {
    const api = await identity({ sub: '其他合成账号' });
    await expect(api.check(issue())).rejects.toThrow('会话已失效');
  });

  it('白名单以外的身份 → 即使验签及在线核验通过也拒绝', async () => {
    const api = await identity({ sub }, []);
    await expect(api.check(issue())).rejects.toThrow('非本次实验身份');
  });

  it('轮换时返回旧刷新凭据 → 不复用', async () => {
    const token = issue();
    const api = await identity({ access_token: '合成访问', refresh_token: token.refresh });
    await expect(api.rotate(token)).rejects.toThrow('轮换失败');
  });

  it('上游返回非字符串刷新凭据 → 停止轮换', async () => {
    const api = await identity({ access_token: '合成访问', refresh_token: 42 });
    await expect(api.rotate(issue())).rejects.toThrow('轮换失败');
  });

  it('在线响应显式标记失效 → 同一用户也拒绝', async () => {
    const api = await identity({ sub, active: false });
    await expect(api.check(issue())).rejects.toThrow('会话已失效');
  });

  it('预置资格已到期 → 不发送登记请求', async () => {
    const device = crypto.randomUUID();
    const grant = { secret: 'A'.repeat(43), expiresAt: Date.now() };
    const api = await identity({ ok: true }, [sub], new Map([[device, grant]]));

    await expect(api.enroll({ ...issue(), sdkDevice: 'sdk' }, device, 'B'.repeat(43))).rejects.toThrow('已过期');
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('登记返回 200 但没有明确确认 → 不签发设备资格', async () => {
    const device = crypto.randomUUID();
    const grant = { secret: 'A'.repeat(43), expiresAt: Date.now() + 60_000 };
    const api = await identity({}, [sub], new Map([[device, grant]]));

    await expect(api.enroll({ ...issue(), sdkDevice: 'sdk' }, device, 'B'.repeat(43))).rejects.toThrow('设备未登记');
    expect(fetch).toHaveBeenCalledTimes(3);
  });

  it('激活仅用该设备的登记证明 → 普通用户调用受限登记接口', async () => {
    const net = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ issuer: base, jwks_uri: base + '/auth/v1/certs' }))
      .mockResolvedValueOnce(Response.json({ keys: [] }))
      .mockResolvedValueOnce(Response.json({ ok: true }));
    vi.stubGlobal('fetch', net);
    const expiresAt = Date.now() + 15_000;
    const device = crypto.randomUUID();
    const secret = 'A'.repeat(43);
    const proof = 'B'.repeat(43);
    const tokens = { ...issue(), sdkDevice: 'sdk-device' };
    const api = await cloudApi(env, [sub], new Map([[device, { secret, expiresAt }]]));

    await expect(api.enroll(tokens, device, proof)).resolves.toBe(expiresAt);

    const headers = new Headers(net.mock.calls[2]?.[1]?.headers);
    expect(headers.get('x-octane-enroll')).toBe(secret);
    expect(headers.get('x-octane-proof')).toBe(proof);
    expect(headers.get('x-octane-device')).toBe(device);
    expect(JSON.parse(String(net.mock.calls[2]?.[1]?.body))).toEqual({ p_action: 'activate', p_device: device, p_value: null });
    await expect(api.enroll(tokens, crypto.randomUUID(), proof)).rejects.toThrow();
    expect(net).toHaveBeenCalledTimes(3);
  });
});

describe('隔离网关 — 用户态固定 RPC', () => {
  it('调用时传递设备证明给 RLS → 仅走固定用户态端点', async () => {
    const net = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ issuer: base, jwks_uri: base + '/auth/v1/certs' }))
      .mockResolvedValueOnce(Response.json({ keys: [] }))
      .mockResolvedValueOnce(Response.json({ value: null }));
    vi.stubGlobal('fetch', net);
    const cloud = await cloudApi(env, []);

    await cloud.rpc({ access: 'test', refresh: 'hidden', sdkDevice: 'sdk' }, 'device', 'proof', 'read', null);

    const [url, options] = net.mock.calls[2]!;
    expect(url).toBe(base + '/v1/rdb/rest/rpc/octane_p0_trial_v2');
    expect(options?.headers).not.toHaveProperty('x-octane-enroll');
    expect(options?.headers).toMatchObject({
      'x-octane-device': 'device', 'x-octane-proof': 'proof', authorization: 'Bearer test',
    });
    expect(JSON.parse(String(options?.body))).toEqual({ p_device: 'device', p_action: 'read', p_value: null });
    expect(options?.redirect).toBe('error');
  });
});
