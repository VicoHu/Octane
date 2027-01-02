// @vitest-environment node
import { generateKeyPairSync, sign } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { syncGateway } from '../gateway.mts';

const env = 'octane-test-abc';
const issuer = 'https://' + env + '.api.tcloudbasegateway.com';
const sub = 'octp0aaaaaaaaaaaaaaaa';
const email = 'a@example.invalid';
const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const registration = 'A'.repeat(43);

function account(profile = {}, fields = {}) {
  const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const unsigned = encode({ alg: 'RS256', kid: 'test' }) + '.' + encode({
    iss: issuer, aud: env, sub, email, role: 'authenticated', exp: Math.floor(Date.now() / 1000) + 600, ...fields,
  });
  const access = unsigned + '.' + sign('RSA-SHA256', Buffer.from(unsigned), privateKey).toString('base64url');
  const net = vi.fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json({ issuer, jwks_uri: issuer + '/auth/v1/certs' }))
    .mockResolvedValueOnce(Response.json({ keys: [{ ...publicKey.export({ format: 'jwk' }), kid: 'test' }] }))
    .mockResolvedValueOnce(Response.json({ sub }))
    .mockResolvedValueOnce(Response.json({ sub, email, status: 'ACTIVE', internal_user_type: 'generalUser', ...profile }));
  vi.stubGlobal('fetch', net);
  return { net, tokens: { access, refresh: '合成刷新', sdkDevice: 'sdk-device' } };
}

afterEach(() => { vi.unstubAllGlobals(); });

describe('受控入口 — 在线邮箱身份', () => {
  it('签名与在线主体一致 → 只返回账号和当前地址，忽略确认时间和客户端资料', async () => {
    const { tokens } = account({ email_confirmed_at: '2026-12-31', meta: { email_verified: true } });
    const gateway = await syncGateway(env, registration);

    await expect(gateway.identity(tokens)).resolves.toEqual({ sub, email });
  });
});

it.each([
  [{ status: undefined }, {}], [{ status: 'BLOCKED' }, {}], [{ internal_user_type: 'anonymous' }, {}], [{}, { is_anonymous: true }],
  [{ email: 'b@example.invalid' }, {}], [{ email: '' }, { email: '' }], [{ sub: '乙' }, {}],
])('账号受限、匿名或身份不再匹配 → 拒绝 %j', async (profile, claims) => {
  const { tokens } = account(profile, claims);
  const gateway = await syncGateway(env, registration);

  await expect(gateway.identity(tokens)).rejects.toThrow('账号状态无效');
});

it('仅向服务端确认且本次准许的账号邮箱申请 USER 挑战 → 只保留短时编号和期限', async () => {
  const { net, tokens } = account();
  const gateway = await syncGateway(env, registration, { sub, email });
  const current = await gateway.identity(tokens);
  net.mockResolvedValueOnce(Response.json({ verification_id: '合成编号', expires_in: 600, is_user: true }));

  await expect(gateway.challenge(current)).resolves.toEqual({ id: '合成编号', seconds: 600 });
  const [url, options] = net.mock.calls.at(-1)!;
  expect(url).toBe(issuer + '/auth/v1/verification');
  expect(JSON.parse(String(options?.body))).toEqual({ target: 'USER', email });
  expect(options?.redirect).toBe('error');
  expect(new Headers(options?.headers).has('authorization')).toBe(false);
});

it('未指定本轮收件人 → 拒绝发信且不调用发信服务', async () => {
  const { net, tokens } = account();
  const gateway = await syncGateway(env, registration);
  const current = await gateway.identity(tokens);

  await expect(gateway.challenge(current)).rejects.toThrow('未开放发信');
  expect(net.mock.calls.some(([url]) => String(url).includes('/verification'))).toBe(false);
});

it('经官方接口验码 → 验证令牌不传给调用者', async () => {
  const { net, tokens } = account();
  const gateway = await syncGateway(env, registration);
  await gateway.identity(tokens);
  net.mockResolvedValueOnce(Response.json({ verification_token: '仅上游持有', expires_in: 600 }));

  await expect(gateway.verify('合成编号', '合成输入')).resolves.toBeUndefined();
  const [url, options] = net.mock.calls.at(-1)!;
  expect(url).toBe(issuer + '/auth/v1/verification/verify');
  expect(JSON.parse(String(options?.body))).toEqual({ verification_id: '合成编号', verification_code: '合成输入' });
});

it('官方只返回 200 未提供有效结果 → 不能签发凭据', async () => {
  const { net, tokens } = account();
  const gateway = await syncGateway(env, registration);
  await gateway.identity(tokens);
  net.mockResolvedValueOnce(Response.json({ ok: true, email_verified: true }));

  await expect(gateway.verify('合成编号', '合成输入')).rejects.toThrow('验码未通过');
});

it('登记与读写走固定普通用户 RPC → 只有登记携带额外登记资格', async () => {
  const { net, tokens } = account();
  const gateway = await syncGateway(env, registration);
  await gateway.identity(tokens);
  const device = crypto.randomUUID();
  const proof = 'I'.repeat(43);
  net.mockResolvedValueOnce(Response.json({ ok: true }))
    .mockResolvedValueOnce(Response.json({ ok: true }))
    .mockResolvedValueOnce(Response.json({ value: null, other: '不可外传' }))
    .mockResolvedValueOnce(Response.json({ ok: true }));

  await expect(gateway.rpc(tokens, device, proof, 'enroll')).resolves.toEqual({ ok: true });
  await expect(gateway.rpc(tokens, device, proof, 'confirm')).resolves.toEqual({ ok: true });
  await expect(gateway.rpc(tokens, device, proof, 'read')).resolves.toEqual({ value: null });
  await expect(gateway.rpc(tokens, device, proof, 'write')).resolves.toEqual({ ok: true });
  for (const [index, [url, options]] of net.mock.calls.slice(-4).entries()) {
    const body = JSON.parse(String(options?.body));
    expect(url).toBe(issuer + '/v1/rdb/rest/rpc/octane_p0_sync_v3');
    expect(body).toEqual({
      p_device: device, p_action: ['enroll', 'confirm', 'read', 'write'][index],
      p_value: index === 3 ? 'https://example.invalid/octane-p0' : null,
    });
    const headers = new Headers(options?.headers);
    expect(headers.get('authorization')).toBe('Bearer ' + tokens.access);
    expect(headers.get('x-octane-proof')).toBe(proof);
    expect(headers.get('x-octane-enroll')).toBe(body.p_action === 'enroll' ? registration : null);
  }
});

it('官方账号状态为 DEFAULT → 返回账号和地址，不返回验码结果', async () => {
  const { tokens } = account({ status: 'DEFAULT' });
  const gateway = await syncGateway(env, registration);
  await expect(gateway.identity(tokens)).resolves.toEqual({ sub, email });
});

it('发信响应缺少明确的注册状态 → 不创建可用挑战', async () => {
  const { net, tokens } = account();
  const gateway = await syncGateway(env, registration, { sub, email });
  const current = await gateway.identity(tokens);
  net.mockResolvedValueOnce(Response.json({ verification_id: '合成编号', expires_in: 600 }));

  await expect(gateway.challenge(current)).rejects.toThrow('未取得验证交易');
});

it('非规范登记凭据 → 鉴权网络请求前拒绝启动', async () => {
  const net = vi.fn();
  vi.stubGlobal('fetch', net);
  await expect(syncGateway(env, 'B'.repeat(43))).rejects.toThrow('登记配置无效');
  expect(net).not.toHaveBeenCalled();
});
