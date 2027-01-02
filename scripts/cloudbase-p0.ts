import { authOrigin } from '../src/services/sync/auth.ts';

// 防止把错误类型的密钥打进扩展。令牌真实性与有效性由云端网关验证。
function isPublishableKey(key: string, id: string): boolean {
  const [, header, payload] = /^([\w-]+)\.([\w-]+)\.[\w-]+$/.exec(key) ?? [];
  if (!header || !payload) return false;
  try {
    const claims = JSON.parse(Buffer.from(payload, 'base64url').toString());
    return JSON.parse(Buffer.from(header, 'base64url').toString()).alg === 'RS256'
      && claims.aud === id && claims.iss === `https://${id}.ap-shanghai.tcb-api.tencentcloudapi.com`
      && claims.sub === 'anon' && claims.scope === 'anonymous'
      && (claims.role === undefined || claims.role === 'anon');
  } catch {
    return false;
  }
}

export function cloudbaseP0Config(env: Record<string, string | undefined>) {
  const { OCTANE_P0_ENV: id, OCTANE_P0_KEY: key } = env;
  let origin = 'https://octane-p0.invalid';
  if (id !== undefined || key !== undefined) {
    const invalid = new Error('CloudBase P0 公开配置无效');
    if (!id || !key || !isPublishableKey(key, id)) throw invalid;
    try {
      origin = authOrigin(id);
    } catch {
      throw invalid;
    }
  }
  return {
    mode: 'production',
    outDir: '.output/cloudbase-p0',
    manifest: { optional_host_permissions: [`${origin}/*`] },
    vite: () => ({
      define: {
        'import.meta.env.OCTANE_P0': '"1"',
        'import.meta.env.OCTANE_P0_KEY': JSON.stringify(key ?? ''),
      },
    }),
  };
}
