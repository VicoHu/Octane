import { authGateway } from '../session-poc/cloud.mts';
import { isNonce } from '../session-poc/exchange.mts';
import type { Tokens } from '../session-poc/sessions.mts';

type Account = { sub: string; email: string };

export async function syncGateway(env: string, registration: string, allowed?: Account) {
  if (!isNonce(registration)) throw new Error('登记配置无效');
  const { request, claims, rotate, logout } = await authGateway(env);
  return {
    async challenge(account: Account) {
      if (!allowed || account.sub !== allowed.sub || account.email !== allowed.email) throw new Error('未开放发信');
      const result = await request('/auth/v1/verification', undefined, { target: 'USER', email: account.email });
      const { verification_id: id, expires_in: seconds } = result;
      if (typeof id !== 'string' || !id.trim() || !Number.isSafeInteger(seconds) || seconds <= 0
          || seconds > 600 || result.is_user !== true) throw new Error('未取得验证交易');
      return { id, seconds: seconds as number };
    },
    async verify(id: string, code: string) {
      const result = await request('/auth/v1/verification/verify', undefined, {
        verification_id: id, verification_code: code,
      });
      if (typeof result.verification_token !== 'string' || !result.verification_token.trim()
        || !Number.isSafeInteger(result.expires_in) || result.expires_in <= 0) throw new Error('验码未通过');
    },
    async rpc(tokens: Tokens, device: string, proof: string, action: 'enroll' | 'confirm' | 'revoke' | 'read' | 'write') {
      const sample = 'https://example.invalid/octane-p0';
      const result = await request('/v1/rdb/rest/rpc/octane_p0_sync_v3', tokens, {
        p_device: device, p_action: action, p_value: action === 'write' ? sample : null,
      }, { device, proof, enrollment: action === 'enroll' ? registration : undefined });
      if (action === 'read') {
        if (result?.value === null || result?.value === sample) return { value: result.value as string | null };
      } else if (result?.ok === true) return { ok: true };
      throw new Error('同步响应无效');
    },
    rotate, logout,
    async identity(tokens: Tokens) {
      const { sub, email, is_anonymous } = await claims(tokens);
      const user = await request('/auth/v1/user/me', tokens);
      if (user.sub !== sub || !['DEFAULT', 'ACTIVE'].includes(user.status) || user.internal_user_type !== 'generalUser'
          || (is_anonymous !== undefined && is_anonymous !== false) || user.email !== email
          || typeof email !== 'string' || !/^[^\s@]+@[^\s@]+$/.test(email)) {
        throw new Error('账号状态无效');
      }
      return { sub, email };
    },
  };
}
