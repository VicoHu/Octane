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
  if (id !== undefined || key !== undefined) {
    if (!id || !key || !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(id) || !isPublishableKey(key, id)) {
      throw new Error('CloudBase P0 公开配置无效');
    }
  }
  const host = id ? `${id}.api.tcloudbasegateway.com` : 'octane-p0.invalid';
  return {
    mode: 'production',
    outDir: '.output/cloudbase-p0',
    manifest: { optional_host_permissions: [`https://${host}/*`] },
    vite: () => ({
      define: {
        'import.meta.env.OCTANE_P0': '"1"',
        'import.meta.env.OCTANE_P0_KEY': JSON.stringify(key ?? ''),
      },
    }),
  };
}
