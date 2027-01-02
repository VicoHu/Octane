import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { handleCloudCommand, respondToCloudCommand } from '../cloudBase';

const home = { id: 'octane', url: 'chrome-extension://octane/home.html', frameId: 0 };
const origins = ['https://octane-test.api.tcloudbasegateway.com/*'];
const request = vi.fn<typeof fetch>();

function storage() {
  const values: Record<string, unknown> = {};
  return {
    setAccessLevel: vi.fn(async () => {}),
    get: async (key: string) => ({ [key]: values[key] }),
    set: async (data: Record<string, unknown>) => { Object.assign(values, data); },
    remove: async (key: string) => { delete values[key]; },
  };
}

beforeEach(() => {
  request.mockReset();
  vi.stubGlobal('fetch', request);
  vi.stubEnv('OCTANE_P0_KEY', 'synthetic');
  vi.stubGlobal('chrome', {
    runtime: {
      id: 'octane',
      getURL: (path: string) => new URL(path, home.url).href,
      getManifest: () => ({ optional_host_permissions: origins }),
    },
    permissions: { contains: async () => true },
    storage: { local: storage(), session: storage() },
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

const tokens = {
  sub: 'X', token_type: 'Bearer', expires_in: 7200, access_token: 'access-x', refresh_token: 'refresh-x',
};

async function login() {
  const initial = await handleCloudCommand({ type: 'octane:p0', action: 'status' }, home);
  request.mockResolvedValueOnce(Response.json(tokens));
  return handleCloudCommand({
    type: 'octane:p0', action: 'signIn', sessionId: initial?.sessionId,
    email: 'x@example.invalid', password: 'synthetic-password',
  }, home);
}

describe('CloudBase 后台命令', () => {
  it('仅自有顶层首页可取得会话代号，其余消息不抢响应', async () => {
    const command = { type: 'octane:p0', action: 'status' };
    const state = await handleCloudCommand(command, home);

    expect(state).toEqual({ sessionId: expect.any(String), signedIn: false });
    expect(handleCloudCommand(command, { ...home, id: 'other' })).toBeUndefined();
    expect(handleCloudCommand(command, { ...home, url: 'https://example.invalid/' })).toBeUndefined();
    expect(handleCloudCommand(command, { ...home, frameId: 5 })).toBeUndefined();
    expect(handleCloudCommand({ type: 'octane:apply-import' }, home)).toBeUndefined();
    expect(request).not.toHaveBeenCalled();
  });

  it('邮箱登录只请求认证服务，跨页面保持登录且不向页面返回令牌', async () => {
    const status = { type: 'octane:p0', action: 'status' };
    const initial = await handleCloudCommand(status, home);
    request.mockResolvedValueOnce(Response.json(tokens));

    const result = await handleCloudCommand({
      type: 'octane:p0', action: 'signIn', sessionId: initial?.sessionId,
      email: 'x@example.invalid', password: 'synthetic-password',
    }, home);

    expect(result).toEqual({ sessionId: expect.any(String), signedIn: true });
    expect(result?.sessionId).not.toBe(initial?.sessionId);
    expect(await handleCloudCommand(status, home)).toEqual(result);
    expect(request.mock.calls.map(([url]) => url)).toEqual(['https://octane-test.api.tcloudbasegateway.com/auth/v1/signin']);
    expect(chrome.storage.local.setAccessLevel).toHaveBeenCalledWith({ accessLevel: 'TRUSTED_CONTEXTS' });
    expect(chrome.storage.session.setAccessLevel).toHaveBeenCalledWith({ accessLevel: 'TRUSTED_CONTEXTS' });
  });

  it('带自定义地址、超长输入或未知动作的命令被拒绝', async () => {
    const state = await handleCloudCommand({ type: 'octane:p0', action: 'status' }, home);
    const command = {
      type: 'octane:p0', action: 'signIn', email: 'x@example.invalid',
      password: 'synthetic-password', sessionId: state?.sessionId,
    };

    expect(handleCloudCommand({ ...command, url: 'https://example.invalid/' }, home)).toBeUndefined();
    expect(handleCloudCommand({ ...command, password: 'x'.repeat(8192) }, home)).toBeUndefined();
    expect(handleCloudCommand({ ...command, action: 'rpc' }, home)).toBeUndefined();
    expect(request).not.toHaveBeenCalled();
  });

  it('撤销可选主机权限后即使已有会话代号也不发送密码', async () => {
    const state = await handleCloudCommand({ type: 'octane:p0', action: 'status' }, home);
    chrome.permissions.contains = vi.fn(async () => false) as typeof chrome.permissions.contains;

    const result = await handleCloudCommand({
      type: 'octane:p0', action: 'signIn', sessionId: state?.sessionId,
      email: 'x@example.invalid', password: 'synthetic-password',
    }, home);

    expect(result).toMatchObject({ error: '请重新授权测试环境' });
    expect(request).not.toHaveBeenCalled();
  });

  it('两个页面同时登录 → 只接受第一个，旧代号不能覆盖新会话', async () => {
    const initial = await handleCloudCommand({ type: 'octane:p0', action: 'status' }, home);
    request.mockImplementation(async () => Response.json(tokens));
    const cmd = {
      type: 'octane:p0', action: 'signIn', sessionId: initial?.sessionId,
      email: 'x@example.invalid', password: 'synthetic-password',
    };

    const [first, second] = await Promise.all([
      handleCloudCommand(cmd, home), handleCloudCommand({ ...cmd, email: 'y@example.invalid' }, home),
    ]);

    expect(first).toMatchObject({ signedIn: true });
    expect(second).toEqual({ error: '会话已变化，请重新打开设置' });
    expect(request).toHaveBeenCalledTimes(1);
  });

  it('退出时网络中断 → 本机立即退出，远端撤销显示未确认', async () => {
    const status = { type: 'octane:p0', action: 'status' };
    const active = await login();
    request.mockRejectedValueOnce(new Error('断网'));

    const result = await handleCloudCommand({ type: 'octane:p0', action: 'signOut', sessionId: active?.sessionId }, home);

    expect(result).toMatchObject({ signedIn: false, revoked: false });
    expect(await handleCloudCommand(status, home)).toEqual({ sessionId: result?.sessionId, signedIn: false });
    expect(request.mock.calls[1]?.[0]).toContain('/user/signout');
  });

  it('重启后两个页面同时请求刷新 → 只消耗一份旧凭据', async () => {
    const active = await login();
    request.mockResolvedValueOnce(Response.json(tokens));
    Object.assign(chrome.storage, { session: storage() });
    const command = { type: 'octane:p0', action: 'refresh', sessionId: active?.sessionId };

    const results = await Promise.all([handleCloudCommand(command, home), handleCloudCommand(command, home)]);

    expect(results[0]).toEqual({ signedIn: true, sessionId: expect.any(String) });
    expect(request.mock.calls.map(([url]) => url)).toEqual([
      'https://octane-test.api.tcloudbasegateway.com/auth/v1/signin',
      'https://octane-test.api.tcloudbasegateway.com/auth/v1/token',
    ]);
  });

  it('刷新响应丢失 → 清除本机凭据并要求重新登录，禁止重用旧刷新令牌', async () => {
    const status = { type: 'octane:p0', action: 'status' };
    const active = await login();
    const refresh = { type: 'octane:p0', action: 'refresh', sessionId: active?.sessionId };
    request.mockRejectedValueOnce(new Error('refresh-x'));

    const result = await handleCloudCommand(refresh, home);
    await handleCloudCommand(refresh, home);

    expect(result).toEqual({ error: '刷新未确认，请重新登录' });
    expect(await handleCloudCommand(status, home)).toMatchObject({ signedIn: false });
    expect(request).toHaveBeenCalledTimes(2);
  });

  it('换到其他构建环境后不读取或发送上一环境的凭据', async () => {
    const status = { type: 'octane:p0', action: 'status' };
    const active = await login();

    Object.assign(chrome.runtime, { getManifest: () => ({
      optional_host_permissions: ['https://other.api.tcloudbasegateway.com/*'],
    }) });

    expect(await handleCloudCommand(status, home)).toMatchObject({ signedIn: false });
    await handleCloudCommand({ type: 'octane:p0', action: 'refresh', sessionId: active?.sessionId }, home);
    expect(request).toHaveBeenCalledTimes(1);
  });

  it('验证码只绑定本次注册邮箱，页面拿不到验证凭据', async () => {
    const status = await handleCloudCommand({ type: 'octane:p0', action: 'status' }, home);
    const base = { type: 'octane:p0', sessionId: status?.sessionId, email: 'x@example.invalid' };
    request.mockResolvedValueOnce(Response.json({ verification_id: 'challenge' }))
      .mockResolvedValueOnce(Response.json({ verification_token: 'verification' }))
      .mockResolvedValueOnce(Response.json(tokens));

    const sent = await handleCloudCommand({ ...base, action: 'signupCode' }, home);
    const confirm = { ...base, action: 'signUp', code: '123456', password: 'synthetic-password' };
    const denied = await handleCloudCommand({ ...confirm, email: 'y@example.invalid' }, home);
    const result = await handleCloudCommand(confirm, home);

    expect(sent).toEqual({ codeSent: true });
    expect(denied).toEqual({ error: '请为当前邮箱重新获取验证码' });
    expect(result).toEqual({ signedIn: true, sessionId: expect.any(String) });
    expect(request).toHaveBeenCalledTimes(3);
  });

  it('未公布 HTTP 找回契约 → 旧页面也不能触发找回和重置请求', async () => {
    const status = await handleCloudCommand({ type: 'octane:p0', action: 'status' }, home);
    const base = { type: 'octane:p0', sessionId: status?.sessionId, email: 'x@example.invalid' };

    const recovery = await handleCloudCommand({ ...base, action: 'recoveryCode' }, home);
    const reset = await handleCloudCommand({ ...base, action: 'resetPassword', code: '123456', password: 'synthetic' }, home);

    expect(recovery).toBeUndefined();
    expect(reset).toBeUndefined();
    expect(request).not.toHaveBeenCalled();
  });

  it('鉴权失败只返回固定提示，不回显请求或服务端正文', async () => {
    const state = await handleCloudCommand({ type: 'octane:p0', action: 'status' }, home);
    request.mockResolvedValueOnce(Response.json({ error: 'secret' }, { status: 400 }));

    const result = await handleCloudCommand({
      type: 'octane:p0', action: 'signIn', sessionId: state?.sessionId,
      email: 'x@example.invalid', password: 'synthetic-password',
    }, home);

    expect(result).toEqual({ error: '云端鉴权失败，请重试' });
  });

  it('刷新返回不同主体 → 不接受新凭据并封存旧会话', async () => {
    const status = { type: 'octane:p0', action: 'status' };
    const initial = await handleCloudCommand(status, home);
    const token = { token_type: 'Bearer', expires_in: 7200, access_token: 'test', refresh_token: 'test' };
    request.mockResolvedValueOnce(Response.json({ ...token, sub: 'X' }))
      .mockResolvedValueOnce(Response.json({ ...token, sub: 'Y' }));
    const active = await handleCloudCommand({
      type: 'octane:p0', action: 'signIn', sessionId: initial?.sessionId,
      email: 'x@example.invalid', password: 'synthetic-password',
    }, home);
    const command = { type: 'octane:p0', action: 'refresh', sessionId: active?.sessionId };

    const result = await handleCloudCommand(command, home);
    await handleCloudCommand(command, home);

    expect(result).toMatchObject({ error: '刷新身份不符，请重新登录' });
    expect(await handleCloudCommand(status, home)).toMatchObject({ signedIn: false });
    expect(request).toHaveBeenCalledTimes(2);
  });

  it('兼容 Chrome 116，同步保留消息通道并仅回复被接管的请求', async () => {
    const reply = vi.fn();

    const ignored = respondToCloudCommand({ type: 'other' }, home, reply);
    const claimed = respondToCloudCommand({ type: 'octane:p0', action: 'status' }, home, reply);

    expect(ignored).toBeUndefined();
    expect(claimed).toBe(true);
    await vi.waitFor(() => expect(reply).toHaveBeenCalledTimes(1));
    expect(reply).toHaveBeenCalledWith({ sessionId: expect.any(String), signedIn: false });
  });

  it('会话存储拒绝限制读取 → 明确提示升级，不读取凭据或访问云端', async () => {
    vi.spyOn(chrome.storage.session, 'setAccessLevel').mockRejectedValueOnce(new Error('不可用'));
    const read = vi.spyOn(chrome.storage.local, 'get');
    const contains = vi.spyOn(chrome.permissions, 'contains');

    const reply = await handleCloudCommand({
      type: 'octane:p0', action: 'signIn', sessionId: 'current',
      email: 'x@example.invalid', password: 'synthetic-password',
    }, home);

    expect(reply?.error).toContain('请升级');
    expect(read).not.toHaveBeenCalled();
    expect(contains).not.toHaveBeenCalled();
    expect(request).not.toHaveBeenCalled();
  });

  it('Chrome 116 无法限制本地读取 → 登录前明确阻止，不保存凭据或发送请求', async () => {
    Reflect.deleteProperty(chrome.storage.local, 'setAccessLevel');
    const read = vi.spyOn(chrome.storage.local, 'get');
    const write = vi.spyOn(chrome.storage.local, 'set');

    const state = await handleCloudCommand({ type: 'octane:p0', action: 'status' }, home);

    expect(state).toMatchObject({ error: '当前浏览器不能限制凭据访问，请升级后再登录' });
    expect(read).not.toHaveBeenCalled();
    expect(write).not.toHaveBeenCalled();
    expect(request).not.toHaveBeenCalled();
  });

  it.each(['session', 'local'] as const)('%s 存储写入失败 → 后续页面不能看到半次登录或续用刷新令牌', async area => {
    await handleCloudCommand({ type: 'octane:p0', action: 'status' }, home);
    const remove = vi.spyOn(chrome.storage.session, 'remove');
    vi.spyOn(chrome.storage[area], 'set').mockRejectedValueOnce(new Error('配额不足'));

    const result = await login();
    const cleanedBeforeReopen = remove.mock.calls.length;
    const state = await handleCloudCommand({ type: 'octane:p0', action: 'status' }, home);

    expect(result).toMatchObject({ error: '无法完成操作，请重新打开设置' });
    expect(state).toMatchObject({ signedIn: false });
    expect(cleanedBeforeReopen).toBe(area === 'local' ? 1 : 0);
    expect(request).toHaveBeenCalledTimes(1);
  });

  it('撤权退出时清理会话存储失败 → 下次检查补清旧凭据，旧代号失效且不联网', async () => {
    const active = await login();
    Object.assign(chrome.permissions, { contains: async () => false });
    const remove = vi.spyOn(chrome.storage.session, 'remove').mockRejectedValueOnce(new Error('清理中断'));
    const old = { type: 'octane:p0', action: 'signOut', sessionId: active?.sessionId };

    const result = await handleCloudCommand(old, home);
    const state = await handleCloudCommand({ type: 'octane:p0', action: 'status' }, home);
    const replay = await handleCloudCommand(old, home);

    expect(result).toMatchObject({ error: '无法完成操作，请重新打开设置' });
    expect(state).toMatchObject({ signedIn: false });
    expect(remove).toHaveBeenCalledTimes(2);
    expect(replay).toMatchObject({ error: '会话已变化，请重新打开设置' });
    expect(request).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['撤销主机权限', async (): Promise<boolean> => false],
    ['权限检查异常', async (): Promise<boolean> => { throw new Error('权限不可用'); }],
  ] as const)('%s → 仍完成本机退出，旧会话不能刷新', async (_, contains) => {
    const active = await login();
    Object.assign(chrome.permissions, { contains });
    const base = { type: 'octane:p0', sessionId: active?.sessionId };

    const result = await handleCloudCommand({ ...base, action: 'signOut' }, home);
    const revoked = await handleCloudCommand({ ...base, action: 'refresh' }, home);
    const state = await handleCloudCommand({ type: 'octane:p0', action: 'status' }, home);

    expect(result).toMatchObject({ signedIn: false, revoked: false });
    expect(revoked).toMatchObject({ error: '会话已变化，请重新打开设置' });
    expect(state).toMatchObject({ signedIn: false });
    expect(request).toHaveBeenCalledTimes(1);
  });

  it('浏览器重启仅余刷新凭据 → 本地状态要求刷新，检查本身不联网', async () => {
    const active = await login();
    Object.assign(chrome.storage, { session: storage() });

    const state = await handleCloudCommand({ type: 'octane:p0', action: 'status' }, home);

    expect(state).toEqual({ signedIn: false, needsRefresh: true, sessionId: active?.sessionId });
    expect(request).toHaveBeenCalledTimes(1);
  });

  it('访问凭据已过期 → 不显示在线登录，也不以过期凭据确认撤销', async () => {
    const active = await login();
    const clock = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 7_200_000);

    const state = await handleCloudCommand({ type: 'octane:p0', action: 'status' }, home);
    const result = await handleCloudCommand({ type: 'octane:p0', action: 'signOut', sessionId: active?.sessionId }, home);
    clock.mockRestore();

    expect(state).toEqual({ signedIn: false, needsRefresh: true, sessionId: active?.sessionId });
    expect(result).toMatchObject({ signedIn: false, revoked: false });
    expect(request).toHaveBeenCalledTimes(1);
  });

  it.each([{ owner: 'Y' }, { path: '/other' }])('身份检查包含额外字段 %o → 发包前拒绝', async (extra) => {
    const active = await login();
    const command = { type: 'octane:p0', action: 'checkAccess', sessionId: active?.sessionId };

    const result = handleCloudCommand({ ...command, ...extra }, home);

    expect(result).toBeUndefined();
    expect(request).toHaveBeenCalledTimes(1);
  });

  it('重启丢失访问凭据 → 身份检查要求先刷新，不能发送旧凭据', async () => {
    const active = await login();
    Object.assign(chrome.storage, { session: storage() });

    const result = await handleCloudCommand({
      type: 'octane:p0', action: 'checkAccess', sessionId: active?.sessionId,
    }, home);

    expect(result).toEqual({ error: '请先刷新会话' });
    expect(request).toHaveBeenCalledTimes(1);
  });

  it('主动检查身份 → 固定无参 RPC 仅返回三项布尔证据', async () => {
    const active = await login();
    const command = { type: 'octane:p0', action: 'checkAccess', sessionId: active?.sessionId };
    const evidence = { hasOwner: true, hasEmail: false, emailVerified: false };
    request.mockResolvedValueOnce(Response.json(evidence));

    const result = await handleCloudCommand(command, home);

    expect(result).toEqual({ evidence });
    expect(request).toHaveBeenLastCalledWith(
      'https://octane-test.api.tcloudbasegateway.com/v1/rdb/rest/rpc/octane_p0_access_v1',
      expect.objectContaining({
        method: 'POST', body: '{}', redirect: 'error', credentials: 'omit',
        headers: expect.objectContaining({ Authorization: 'Bearer access-x' }),
      }),
    );
  });

  it.each([
    null,
    { hasOwner: false, hasEmail: false, emailVerified: false },
    { hasOwner: true, hasEmail: false, emailVerified: 'true' },
    { hasOwner: true, hasEmail: 'unknown', emailVerified: false },
  ])('身份探针返回无效声明 %o → 不可转发给页面', async (reply) => {
    const active = await login();
    request.mockResolvedValueOnce(Response.json(reply));

    const result = await handleCloudCommand({
      type: 'octane:p0', action: 'checkAccess', sessionId: active?.sessionId,
    }, home);

    expect(result).toEqual({ error: '无法核实身份声明' });
  });
});
