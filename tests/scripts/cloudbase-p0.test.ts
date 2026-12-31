import { describe, expect, it } from 'vitest';
import { cloudbaseP0Config } from '../../scripts/cloudbase-p0';

// 只验证打包选项。合成载荷取自 Auth v3 的 Publishable Key 字段示例，无真实签名。
const issuer = 'https://p0-test.ap-shanghai.tcb-api.tencentcloudapi.com';
function sampleKey(overrides = {}) {
  const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const claims = { iss: issuer, aud: 'p0-test', sub: 'anon', scope: 'anonymous', ...overrides };
  return [encode({ alg: 'RS256' }), encode(claims), 'ZmFrZQ'].join('.');
}

describe('CloudBase P0 独立构建', () => {
  it('未配置环境 → 输出到独立目录且仅可申请离线占位域', () => {
    const config = cloudbaseP0Config({});

    expect(config).toMatchObject({
      outDir: '.output/cloudbase-p0',
      manifest: { optional_host_permissions: ['https://octane-p0.invalid/*'] },
    });
    expect(config.vite().define['import.meta.env.OCTANE_P0_KEY']).toBe('""');
  });

  it('传入本环境公开配置 → 仅声明对应网关并注入公开密钥', () => {
    const key = sampleKey();

    const config = cloudbaseP0Config({ OCTANE_P0_ENV: 'p0-test', OCTANE_P0_KEY: key });

    expect(config.manifest.optional_host_permissions).toEqual(['https://p0-test.api.tcloudbasegateway.com/*']);
    expect(config.vite().define['import.meta.env.OCTANE_P0_KEY']).toBe(JSON.stringify(key));
  });

  it('环境标识与公开密钥未配对 → 阻止构建', () => {
    expect(() => cloudbaseP0Config({ OCTANE_P0_ENV: 'p0-test' })).toThrow('公开配置无效');
    expect(() => cloudbaseP0Config({ OCTANE_P0_KEY: sampleKey() })).toThrow('公开配置无效');
  });

  it('把可选域扩成通配符 → 即使公开字段相符也阻止构建', () => {
    const key = sampleKey({ aud: '*', iss: 'https://*.ap-shanghai.tcb-api.tencentcloudapi.com' });

    expect(() => cloudbaseP0Config({ OCTANE_P0_ENV: '*', OCTANE_P0_KEY: key })).toThrow('公开配置无效');
  });

  it('提交不可解析的密钥 → 仅报配置错误且不打印原文', () => {
    const privateValue = Buffer.from('不应出现在构建日志').toString('base64url');
    const config = { OCTANE_P0_ENV: 'p0-test', OCTANE_P0_KEY: `e30.${privateValue}.ZmFrZQ` };

    expect(() => cloudbaseP0Config(config)).toThrow(/^CloudBase P0 公开配置无效$/);
  });

  it('误用管理员密钥或用户令牌 → 不生成带特权的扩展', () => {
    for (const claims of [{ role: 'service_role' }, { sub: 'user-1' }, { scope: 'sso user' }]) {
      const key = sampleKey(claims);

      expect(() => cloudbaseP0Config({ OCTANE_P0_ENV: 'p0-test', OCTANE_P0_KEY: key })).toThrow('公开配置无效');
    }
  });

  it('受众或签发方与目标环境不符 → 拒绝跨环境使用密钥', () => {
    for (const claims of [{ aud: 'other' }, { iss: 'https://other.ap-shanghai.tcb-api.tencentcloudapi.com' }]) {
      const key = sampleKey(claims);

      expect(() => cloudbaseP0Config({ OCTANE_P0_ENV: 'p0-test', OCTANE_P0_KEY: key })).toThrow('公开配置无效');
    }
  });

  it('实验包保留发布模式 → 仅通过显式开关启用 P0', () => {
    const config = cloudbaseP0Config({});

    expect(config.mode).toBe('production');
    expect(config.vite().define['import.meta.env.OCTANE_P0']).toBe('"1"');
  });
});
