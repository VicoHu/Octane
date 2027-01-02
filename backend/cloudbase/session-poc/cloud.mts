import { createPublicKey, verify } from 'node:crypto';
import type { SessionApi, Tokens } from './sessions.mts';

const trialRpc = '/v1/rdb/rest/rpc/octane_p0_trial_v2';
type Grant = { secret: string; expiresAt: number };

// 两个隔离入口共用固定网关、签发方、在线核验和用户会话轮换。
export async function authGateway(env: string) {
  if (!/^octane-test-[a-z0-9]+$/.test(env)) throw new Error('实验配置不符');
  const base = 'https://' + env + '.api.tcloudbasegateway.com';
  async function request(path: string, tokens?: Tokens, body?: object, binding?: { device: string; proof: string; enrollment?: string }) {
    const result = await fetch(base + path, {
      method: body ? 'POST' : 'GET', redirect: 'error', credentials: 'omit', signal: AbortSignal.timeout(10_000),
      headers: {
        ...(tokens ? { 'x-device-id': tokens.sdkDevice } : {}),
        ...(binding ? { 'x-octane-device': binding.device, 'x-octane-proof': binding.proof } : {}),
        ...(binding?.enrollment ? { 'x-octane-enroll': binding.enrollment } : {}),
        ...(tokens && path !== '/auth/v1/token' ? { authorization: 'Bearer ' + tokens.access } : {}),
        ...(body ? { 'content-type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (!result.ok) throw new Error('上游拒绝请求');
    if (path !== '/auth/v1/user/signout') return result.json();
  }
  const discovery = await request('/.well-known/openid-configuration');
  if (discovery.issuer !== base || discovery.jwks_uri !== base + '/auth/v1/certs') throw new Error('签发方不符');
  const jwks: Array<JsonWebKey & { kid: string }> = (await request('/auth/v1/certs')).keys;
  const decode = (part: string) => JSON.parse(Buffer.from(part, 'base64url').toString());
  return {
    request,
    async claims(tokens: Tokens) {
      const parts = tokens.access.split('.');
      if (parts.length !== 3) throw new Error('令牌无效');
      const [header, claims, signature] = parts as [string, string, string];
      const jwtHeader = decode(header);
      const key = jwks.find(k => k.kty === 'RSA' && k.kid === jwtHeader.kid &&
        (!k.alg || k.alg === 'RS256') && (!k.use || k.use === 'sig'));
      if (jwtHeader.alg !== 'RS256' || typeof jwtHeader.kid !== 'string' || jwtHeader.crit || !key ||
        !verify('RSA-SHA256', Buffer.from(header + '.' + claims),
          createPublicKey({ key, format: 'jwk' }), Buffer.from(signature, 'base64url'))) throw new Error('验签失败');
      const user = decode(claims);
      const now = Date.now() / 1000;
      if (user.iss !== base || user.aud !== env || user.role !== 'authenticated' ||
          typeof user.sub !== 'string' || !user.sub.trim() || user.sub === 'anon' ||
          !Number.isSafeInteger(user.exp) || user.exp <= now ||
          (user.nbf !== undefined && (!Number.isSafeInteger(user.nbf) || user.nbf > now))) {
        throw new Error('身份无效');
      }
      const info = await request('/auth/v1/token/introspect', tokens);
      if (info.sub !== user.sub || (info.active !== undefined && info.active !== true)) throw new Error('会话已失效');
      return user as { sub: string; email?: unknown; is_anonymous?: unknown };
    },
    async rotate(tokens: Tokens) {
      const result = await request('/auth/v1/token', tokens, { grant_type: 'refresh_token', refresh_token: tokens.refresh });
      if (typeof result.access_token !== 'string' || !result.access_token.trim() ||
          typeof result.refresh_token !== 'string' || !result.refresh_token.trim() ||
          result.refresh_token === tokens.refresh) throw new Error('轮换失败');
      return { access: result.access_token, refresh: result.refresh_token, sdkDevice: tokens.sdkDevice };
    },
    async logout(tokens: Tokens) {
      await request('/auth/v1/user/signout', tokens, {});
    },
  };
}

// 保留 v2 预置合成账号试验，不能从这里获取 v3 的登记资格。
export async function cloudApi(env: string, accounts: string[], grants = new Map<string, Grant>()): Promise<SessionApi> {
  if (!accounts.every(a => /^octp0[a-f0-9]{16}$/.test(a))) throw new Error('实验配置不符');
  const { request, claims, rotate, logout } = await authGateway(env);
  return {
    rotate, logout,
    async check(tokens) {
      const { sub } = await claims(tokens);
      if (!accounts.includes(sub)) throw new Error('非本次实验身份');
      return sub;
    },
    async enroll(tokens, device, proof) {
      const grant = grants.get(device);
      if (!grant?.secret || !Number.isSafeInteger(grant.expiresAt) || grant.expiresAt <= Date.now()) throw new Error('设备未预置或已过期');
      const result = await request(trialRpc, tokens, {
        p_device: device, p_action: 'activate', p_value: null,
      }, { device, proof, enrollment: grant.secret });
      if (result?.ok !== true) throw new Error('设备未登记');
      return grant.expiresAt;
    },
    async rpc(tokens, device, proof, action, value) {
      const rpcResult = await request(trialRpc, tokens, {
        p_device: device, p_action: action, p_value: value,
      }, { device, proof });
      if (action !== 'read' && rpcResult?.ok === true) return { ok: true };
      if (action === 'read' && (rpcResult?.value === null || rpcResult?.value === 'https://example.invalid/octane-p0')) return { value: rpcResult.value };
      throw new Error('未知同步响应');
    },
  };
}
