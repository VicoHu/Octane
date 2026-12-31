export interface AuthConfig {
  envId: string;
  publishableKey: string;
}

export interface AuthSession {
  sub: string;
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
}

export class AuthError extends Error {}

function required(value: unknown): string {
  if (typeof value !== 'string' || !value.trim()) throw new AuthError('鉴权响应无效，请重新登录');
  return value;
}

export function authOrigin(envId: string): string {
  if (!/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(envId)) {
    throw new AuthError('云环境配置无效');
  }
  return `https://${envId}.api.tcloudbasegateway.com`;
}

export function createAuth({ envId, publishableKey }: AuthConfig, deviceId: string) {
  const base = `${authOrigin(envId)}/auth/v1`;

  async function post(path: string, data: Record<string, string>, bearer = publishableKey) {
    if (!publishableKey.trim()) throw new AuthError('未配置云端鉴权');
    const response = await fetch(`${base}/${path}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${bearer}`,
        'x-device-id': deviceId,
      },
      body: JSON.stringify(data),
      redirect: 'error',
      credentials: 'omit',
      signal: AbortSignal.timeout(15_000),
    }).catch(() => {
      throw new AuthError('无法连接云端，请检查网络后重试');
    });
    if (!response.ok) {
      const body = await response.json().catch(() => null);
      if (body?.error === 'invalid_verification_code') {
        throw new AuthError('验证码无效或已过期，请重新获取');
      }
      if (body?.error === 'captcha_required') {
        throw new AuthError('需要完成官方图片验证，本实验暂不支持');
      }
      if (body?.error === 'invalid_username_or_password') {
        throw new AuthError('请检查邮箱和密码后重试');
      }
      if (response.status === 429) {
        const wait = Number(response.headers.get('Retry-After'));
        throw new AuthError(Number.isSafeInteger(wait) && wait > 0
          ? `请求过于频繁，请在 ${wait} 秒后重试`
          : '请求过于频繁，请稍后重试');
      }
      throw new AuthError('云端鉴权失败，请重试');
    }
    if (path === 'reset' || path === 'user/signout') return;
    return response.json().catch(() => {
      throw new AuthError('鉴权响应无效，请重新登录');
    });
  }

  async function verify(verificationId: string, code: string) {
    const body = await post('verification/verify', {
      verification_id: verificationId,
      verification_code: code,
    });
    return required(body?.verification_token);
  }

  async function session(path: string, data: Record<string, string>): Promise<AuthSession> {
    const body: Record<string, unknown> = await post(path, data);
    if (required(body?.token_type).toLowerCase() !== 'bearer' || typeof body.expires_in !== 'number'
      || !Number.isSafeInteger(body.expires_in) || body.expires_in <= 0) {
      throw new AuthError('鉴权响应无效，请重新登录');
    }
    return {
      sub: required(body.sub),
      accessToken: required(body.access_token),
      refreshToken: required(body.refresh_token),
      expiresIn: body.expires_in,
    };
  }

  return {
    async sendCode(email: string, purpose: 'signup' | 'recovery') {
      const body = await post('verification', purpose === 'recovery'
        ? { email, target: 'USER', usage: 'recovery' }
        : { email, target: 'ANY', usage: 'email' });
      return required(body?.verification_id);
    },
    async signUp(email: string, password: string, verificationId: string, code: string) {
      return session('signup', { email, password, verification_token: await verify(verificationId, code) });
    },
    async resetPassword(email: string, newPassword: string, verificationId: string, code: string) {
      await post('reset', { email, new_password: newPassword, verification_token: await verify(verificationId, code) });
    },
    signIn(email: string, password: string) {
      return session('signin', { username: email, password });
    },
    refresh(refreshToken: string) {
      return session('token', { grant_type: 'refresh_token', refresh_token: refreshToken });
    },
    async signOut(accessToken: string) {
      await post('user/signout', {}, accessToken);
    },
  };
}
