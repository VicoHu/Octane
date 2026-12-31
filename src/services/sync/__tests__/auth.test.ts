import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthError, createAuth } from '../auth';

const config = { envId: 'poc-111', publishableKey: 'synthetic-public' };
const origin = 'https://poc-111.api.tcloudbasegateway.com/auth/v1';
const email = 'x@example.invalid';
const session = {
  token_type: 'Bearer',
  sub: '9876543210123456789',
  access_token: 'synthetic-access',
  refresh_token: 'synthetic-refresh',
  expires_in: 7200,
};

describe('云端鉴权 HTTP 适配器', () => {
  const http = vi.fn<typeof fetch>();
  beforeEach(() => {
    http.mockReset();
    vi.stubGlobal('fetch', http);
  });
  afterEach(() => vi.unstubAllGlobals());

  it('邮箱登录 → 仅向固定网关发出禁止重定向的请求并取得本设备会话', async () => {
    http.mockResolvedValue(Response.json(session));

    const result = await createAuth(config, 'device-a').signIn(email, '示例密码');

    expect(http).toHaveBeenCalledWith(`${origin}/signin`, expect.objectContaining({
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer synthetic-public',
        'x-device-id': 'device-a',
      },
      body: JSON.stringify({ username: email, password: '示例密码' }),
      redirect: 'error',
      credentials: 'omit',
    }));
    expect(result).toEqual({
      sub: '9876543210123456789',
      accessToken: 'synthetic-access',
      refreshToken: 'synthetic-refresh',
      expiresIn: 7200,
    });
  });

  it('环境标识夹带域名或路径 → 凭据发包前拒绝', () => {
    const invalid = { ...config, envId: 'example.invalid/path' };

    expect(() => createAuth(invalid, 'device-a')).toThrow(AuthError);
    expect(http).not.toHaveBeenCalled();
  });

  it('刷新 → 使用原刷新令牌换取新凭据', async () => {
    http.mockResolvedValue(Response.json(session));

    const result = await createAuth(config, 'device-a').refresh('old-refresh');

    expect(http).toHaveBeenCalledWith(`${origin}/token`, expect.objectContaining({
      body: JSON.stringify({ grant_type: 'refresh_token', refresh_token: 'old-refresh' }),
    }));
    expect(result.refreshToken).toBe('synthetic-refresh');
  });

  it('退出 → 只携带当前设备和会话，忽略服务端跳转指示', async () => {
    http.mockResolvedValue(Response.json({ redirect_uri: 'https://example.invalid/' }));

    await createAuth(config, 'device-a').signOut('current-access');

    expect(http).toHaveBeenCalledExactlyOnceWith(`${origin}/user/signout`, expect.objectContaining({
      headers: expect.objectContaining({ Authorization: 'Bearer current-access', 'x-device-id': 'device-a' }),
      body: '{}',
    }));
  });

  it('网关拒绝退出 → 不误报已撤销，不向页面传递原始错误', async () => {
    http.mockResolvedValue(Response.json({
      error: 'invalid_argument',
      error_description: '含测试邮箱 x@example.invalid',
    }, { status: 400 }));

    const result = createAuth(config, 'device-a').signOut('current-access');

    await expect(result).rejects.toBeInstanceOf(AuthError);
    await expect(result).rejects.toThrow('云端鉴权失败，请重试');
  });

  it('网络中断 → 仅返回脱敏的连接提示', async () => {
    http.mockRejectedValue(new TypeError('模拟错误 x@example.invalid'));

    await expect(createAuth(config, 'device-a').refresh('old-refresh'))
      .rejects.toThrow('无法连接云端，请检查网络后重试');
  });

  it('回包不是 JSON → 不显示包含个人信息的解析错误', async () => {
    http.mockResolvedValue(new Response('x@example.invalid'));

    await expect(createAuth(config, 'device-a').refresh('old-refresh'))
      .rejects.toThrow('鉴权响应无效，请重新登录');
  });

  it('刷新未返回新令牌 → 不产生残缺会话', async () => {
    http.mockResolvedValue(Response.json({ ...session, refresh_token: undefined }));

    await expect(createAuth(config, 'device-a').refresh('old-refresh'))
      .rejects.toThrow('鉴权响应无效，请重新登录');
  });

  it('申请注册验证码 → 仅请求邮箱验证码，返回验证标识', async () => {
    http.mockResolvedValue(Response.json({ verification_id: 'v1', expires_in: 600, is_user: false }));

    const id = await createAuth(config, 'device-a').sendCode(email, 'signup');

    expect(id).toBe('v1');
    expect(http).toHaveBeenCalledWith(`${origin}/verification`, expect.objectContaining({
      body: JSON.stringify({ email, target: 'ANY', usage: 'email' }),
    }));
  });

  it('找回密码 → 只向已注册邮箱请求重置验证码', async () => {
    http.mockResolvedValue(Response.json({ verification_id: 'v2', expires_in: 600, is_user: true }));

    await createAuth(config, 'device-a').sendCode(email, 'recovery');

    expect(http).toHaveBeenCalledWith(`${origin}/verification`, expect.objectContaining({
      body: JSON.stringify({ email, target: 'USER', usage: 'recovery' }),
    }));
  });

  it('邮箱注册 → 将验证码换成一次性凭据后注册并取得会话', async () => {
    http.mockResolvedValueOnce(Response.json({ verification_token: 'proof', expires_in: 600 }))
      .mockResolvedValueOnce(Response.json(session));

    const result = await createAuth(config, 'device-a').signUp(email, '示例密码', 'v1', '111111');

    expect(http).toHaveBeenNthCalledWith(1, `${origin}/verification/verify`, expect.objectContaining({
      body: JSON.stringify({ verification_id: 'v1', verification_code: '111111' }),
    }));
    expect(http).toHaveBeenNthCalledWith(2, `${origin}/signup`, expect.objectContaining({
      body: JSON.stringify({ email, password: '示例密码', verification_token: 'proof' }),
    }));
    expect(result.sub).toBe('9876543210123456789');
  });

  it('验证通过后找回密码 → 只向重置接口提交新密码与一次性凭据', async () => {
    http.mockResolvedValueOnce(Response.json({ verification_token: 'proof', expires_in: 600 }))
      .mockResolvedValueOnce(new Response());

    await createAuth(config, 'device-a').resetPassword(email, '新密码', 'v2', '111111');

    expect(http).toHaveBeenNthCalledWith(2, `${origin}/reset`, expect.objectContaining({
      body: JSON.stringify({ email, new_password: '新密码', verification_token: 'proof' }),
    }));
    expect(http).toHaveBeenCalledTimes(2);
  });

  it('验证码错误 → 提示重新申请且不提交密码', async () => {
    http.mockResolvedValue(Response.json({ error: 'invalid_verification_code' }, { status: 400 }));

    const result = createAuth(config, 'device-a').signUp(email, '示例密码', 'v1', '000000');

    await expect(result).rejects.toThrow('验证码无效或已过期，请重新获取');
    expect(http).toHaveBeenCalledTimes(1);
  });

  it('要求图片验证 → 阻止发送并提示需要官方验证', async () => {
    http.mockResolvedValue(Response.json({ error: 'captcha_required' }, { status: 400 }));

    await expect(createAuth(config, 'device-a').sendCode(email, 'signup'))
      .rejects.toThrow('需要完成官方图片验证，本实验暂不支持');
  });

  it('操作被限流 → 展示服务端要求的等待秒数', async () => {
    http.mockResolvedValue(new Response(null, { status: 429, headers: { 'Retry-After': '60' } }));

    await expect(createAuth(config, 'device-a').sendCode(email, 'signup'))
      .rejects.toThrow('请求过于频繁，请在 60 秒后重试');
  });

  it('密码错误 → 提示检查账号，不显示错误详情', async () => {
    http.mockResolvedValue(Response.json({ error: 'invalid_username_or_password' }, { status: 400 }));

    await expect(createAuth(config, 'device-a').signIn(email, '示例密码'))
      .rejects.toThrow('请检查邮箱和密码后重试');
  });

  it('离线包未配置公开密钥 → 禁止向占位域名提交邮箱', async () => {
    const offline = { envId: 'offline', publishableKey: '' };
    http.mockResolvedValue(Response.json({ verification_id: 'v3', expires_in: 600 }));

    await expect(createAuth(offline, 'device-a').sendCode(email, 'signup'))
      .rejects.toThrow('未配置云端鉴权');
    expect(http).not.toHaveBeenCalled();
  });

  it('网关持续无响应 → 15 秒后取消请求，释放后台任务', async () => {
    // jsdom 的原生超时不受 Vitest 虚拟时钟推进，只替换平台定时边界。
    vi.useFakeTimers();
    const timer = vi.spyOn(AbortSignal, 'timeout').mockImplementation((ms) => {
      const controller = new AbortController();
      setTimeout(() => controller.abort(new DOMException('请求超时', 'TimeoutError')), ms);
      return controller.signal;
    });
    try {
      http.mockImplementation((_url, init) => new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(init.signal?.reason));
      }));

      const result = createAuth(config, 'device-a').refresh('old-refresh');
      const signal = http.mock.calls[0]?.[1]?.signal;

      vi.advanceTimersByTime(14_999);
      expect(signal?.aborted).toBe(false);
      vi.advanceTimersByTime(1);
      expect(signal?.aborted).toBe(true);
      await expect(result).rejects.toThrow('无法连接云端，请检查网络后重试');
    } finally {
      timer.mockRestore();
      vi.useRealTimers();
    }
  });

  it('服务端返回小写 bearer → 按 OAuth 2.0 接受同类令牌', async () => {
    http.mockResolvedValue(Response.json({ ...session, token_type: 'bearer' }));

    const result = await createAuth(config, 'device-a').refresh('old-refresh');

    expect(result.accessToken).toBe('synthetic-access');
  });
});
