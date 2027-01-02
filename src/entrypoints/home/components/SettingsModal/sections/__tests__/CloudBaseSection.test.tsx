import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CloudBaseSection } from '../CloudBaseSection';

afterEach(() => vi.unstubAllGlobals());

function trustedStorage() {
  return {
    local: { setAccessLevel: vi.fn().mockResolvedValue(undefined) },
    session: { setAccessLevel: vi.fn().mockResolvedValue(undefined) },
  };
}

function installTestEnvironment() {
  const sendMessage = vi.fn(async ({ action }: { action: string }): Promise<Record<string, unknown>> => ({
    signedIn: action === 'signIn', sessionId: 'current',
  }));
  vi.stubGlobal('chrome', {
    storage: trustedStorage(),
    permissions: { request: async () => true },
    runtime: {
      getManifest: () => ({ optional_host_permissions: ['https://octane-test.api.tcloudbasegateway.com/*'] }),
      sendMessage,
    },
  });
  return sendMessage;
}

describe('CloudBase 实验设置', () => {
  it('浏览器缺少本地存储访问限制 → 提示升级并在申请权限前阻止云登录', async () => {
    const user = userEvent.setup();
    const send = installTestEnvironment();
    Reflect.deleteProperty(chrome.storage.local, 'setAccessLevel');
    const request = vi.spyOn(chrome.permissions, 'request');

    render(<CloudBaseSection />);

    expect(await screen.findByText(/请升级浏览器后再使用云登录与同步/)).toHaveTextContent('仍可使用本机功能');
    const access = screen.getByRole('button', { name: '允许访问测试环境' });
    expect(access).toBeDisabled();
    await user.click(access);
    expect(screen.getByRole('button', { name: '查看本机登录状态' })).toBeDisabled();
    expect(screen.queryByLabelText('账号密码')).not.toBeInTheDocument();
    expect(request).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
  });

  it('浏览器没有返回受限存储的确认 → 拒绝云权限，保留离线演练', async () => {
    const send = installTestEnvironment();
    const request = vi.spyOn(chrome.permissions, 'request');
    Object.assign(chrome.runtime, { getManifest: () => ({ optional_host_permissions: ['https://octane-p0.invalid/*'] }) });
    Object.assign(chrome.storage.session, { setAccessLevel: () => undefined });

    render(<CloudBaseSection />);

    expect(await screen.findByText(/请升级浏览器/)).toBeVisible();
    expect(screen.getByRole('button', { name: '允许访问测试环境' })).toBeDisabled();
    expect(screen.getByRole('button', { name: '模拟登录 X' })).toBeEnabled();
    expect(request).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
  });

  it('拒绝权限 → 仍可仅在本机使用，不发送认证请求', async () => {
    const user = userEvent.setup();
    const request = vi.fn(async () => false);
    const sendMessage = vi.fn();
    vi.stubGlobal('chrome', {
      storage: trustedStorage(),
      permissions: { request },
      runtime: {
        getManifest: () => ({ optional_host_permissions: ['https://octane-p0.invalid/*'] }),
        sendMessage,
      },
    });

    render(<CloudBaseSection />);
    expect(request).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: '允许访问测试环境' }));

    expect(await screen.findByRole('status')).toHaveTextContent('未授权，可继续在本机使用');
    expect(request).toHaveBeenCalledWith({ origins: ['https://octane-p0.invalid/*'] });
    expect(sendMessage).not.toHaveBeenCalled();
  });

  it('离线包即使获准也不收集账号或密码', async () => {
    const user = userEvent.setup();
    const sendMessage = vi.fn();
    vi.stubGlobal('chrome', {
      storage: trustedStorage(),
      permissions: { request: async () => true },
      runtime: {
        getManifest: () => ({ optional_host_permissions: ['https://octane-p0.invalid/*'] }),
        sendMessage,
      },
    });

    render(<CloudBaseSection />);
    await user.click(screen.getByRole('button', { name: '允许访问测试环境' }));

    expect(await screen.findByRole('status')).toHaveTextContent('离线包未连接云环境');
    expect(screen.queryByLabelText('账号密码')).not.toBeInTheDocument();
    expect(sendMessage).not.toHaveBeenCalled();
  });

  it('只在用户授权并登录后显示身份状态，不自动启用同步', async () => {
    const user = userEvent.setup();
    const send = installTestEnvironment();
    render(<CloudBaseSection />);

    await user.click(screen.getByRole('button', { name: '允许访问测试环境' }));
    await user.type(await screen.findByLabelText('测试邮箱'), 'x@example.invalid');
    await user.type(screen.getByLabelText('账号密码'), 'synthetic-password');
    await user.click(screen.getByRole('button', { name: '登录' }));

    expect(await screen.findByRole('status')).toHaveTextContent('已登录，尚未启用同步');
    expect(screen.queryByLabelText('账号密码')).not.toBeInTheDocument();
    expect(send.mock.calls.map(([message]) => message.action)).toEqual(['status', 'signIn']);
  });

  it('登录失败清空密码，只显示后台的脱敏错误，仍能重试', async () => {
    const user = userEvent.setup();
    const send = installTestEnvironment();
    render(<CloudBaseSection />);
    await user.click(screen.getByRole('button', { name: '允许访问测试环境' }));
    send.mockResolvedValueOnce({ error: '请检查邮箱和密码后重试' });
    await user.type(await screen.findByLabelText('测试邮箱'), 'x@example.invalid');
    await user.type(screen.getByLabelText('账号密码'), 'wrong');

    await user.click(screen.getByRole('button', { name: '登录' }));

    expect(await screen.findByRole('status')).toHaveTextContent('请检查邮箱和密码后重试');
    expect(screen.getByLabelText('账号密码')).toHaveValue('');
  });

  it('已有登录可手动轮换后退出，离线撤销结果明确', async () => {
    const user = userEvent.setup();
    const send = installTestEnvironment();
    send.mockResolvedValueOnce({ sessionId: 'before', signedIn: true })
      .mockResolvedValueOnce({ sessionId: 'after', signedIn: true })
      .mockResolvedValueOnce({ sessionId: 'out', signedIn: false, revoked: false });
    render(<CloudBaseSection />);

    await user.click(screen.getByRole('button', { name: '允许访问测试环境' }));
    await user.click(await screen.findByRole('button', { name: '刷新会话' }));
    await user.click(screen.getByRole('button', { name: '退出本机' }));

    expect(await screen.findByRole('status')).toHaveTextContent('本机已退出，服务端撤销未确认');
    expect(send).toHaveBeenLastCalledWith({ type: 'octane:p0', action: 'signOut', sessionId: 'after' });
  });

  it('注册必须先请求验证码再提交，密码只随确认发送', async () => {
    const user = userEvent.setup();
    const send = installTestEnvironment();
    render(<CloudBaseSection />);
    await user.click(screen.getByRole('button', { name: '允许访问测试环境' }));
    send.mockResolvedValueOnce({ codeSent: true }).mockResolvedValueOnce({ signedIn: true, sessionId: 'X' });
    await user.type(await screen.findByLabelText('测试邮箱'), 'x@example.invalid');

    await user.click(screen.getByRole('button', { name: '发送注册验证码' }));
    await user.type(await screen.findByLabelText('邮箱验证码'), '123456');
    await user.type(screen.getByLabelText('账号密码'), 'synthetic');
    await user.click(screen.getByRole('button', { name: '注册并登录' }));

    expect(send.mock.calls[1]?.[0]).toEqual({
      type: 'octane:p0', action: 'signupCode', email: 'x@example.invalid', sessionId: 'current',
    });
    expect(send.mock.calls[2]?.[0]).toMatchObject({ action: 'signUp', code: '123456' });
    expect(await screen.findByRole('status')).toHaveTextContent('已登录');
  });

  it('公开 HTTP 找回契约未确认 → 提示限制，不向用户收集重置密码', async () => {
    const user = userEvent.setup();
    const send = installTestEnvironment();
    render(<CloudBaseSection />);

    await user.click(screen.getByRole('button', { name: '允许访问测试环境' }));

    expect(await screen.findByText('实验包暂不支持找回密码')).toBeVisible();
    expect(screen.queryByRole('button', { name: '发送找回验证码' })).not.toBeInTheDocument();
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('本机演练不要求云权限，测试环境域名由打包配置限定', async () => {
    const request = vi.fn();
    vi.stubGlobal('chrome', {
      storage: trustedStorage(),
      permissions: { request },
      runtime: { getManifest: () => ({ optional_host_permissions: ['https://octane-p0.invalid/*'] }) },
    });

    render(<CloudBaseSection />);

    expect(await screen.findByText('仅在本机使用')).toBeVisible();
    expect(screen.getByRole('button', { name: '模拟登录 X' })).toBeEnabled();
    expect(screen.getByText(/octane-p0.invalid/)).toBeVisible();
    expect(request).not.toHaveBeenCalled();
  });

  it('浏览器无法弹出授权提示 → 保持本机可用，允许再次请求', async () => {
    const user = userEvent.setup();
    const send = installTestEnvironment();
    Object.assign(chrome.permissions, { request: async () => { throw new Error('授权不可用'); } });
    render(<CloudBaseSection />);

    await user.click(screen.getByRole('button', { name: '允许访问测试环境' }));

    expect(await screen.findByRole('status')).toHaveTextContent('未授权，可继续在本机使用');
    expect(screen.getByRole('button', { name: '允许访问测试环境' })).toBeEnabled();
    expect(send).not.toHaveBeenCalled();
  });

  it('已撤销主机权限也能检查登录并退出本机', async () => {
    const user = userEvent.setup();
    const send = installTestEnvironment();
    const request = vi.fn(async () => false);
    Object.assign(chrome.permissions, { request });
    send.mockResolvedValueOnce({ signedIn: true, sessionId: 'x' })
      .mockResolvedValueOnce({ signedIn: false, sessionId: 'out', revoked: false });

    render(<CloudBaseSection />);
    await user.click(screen.getByRole('button', { name: '查看本机登录状态' }));
    await user.click(await screen.findByRole('button', { name: '退出本机' }));

    expect(screen.getByRole('status')).toHaveTextContent('本机已退出，服务端撤销未确认');
    expect(request).not.toHaveBeenCalled();
    expect(screen.queryByLabelText('账号密码')).not.toBeInTheDocument();
  });

  it('更改测试邮箱 → 不沿用原账号密码', async () => {
    const user = userEvent.setup();
    installTestEnvironment();
    render(<CloudBaseSection />);
    await user.click(screen.getByRole('button', { name: '允许访问测试环境' }));
    await user.type(await screen.findByLabelText('测试邮箱'), 'x@example.invalid');
    await user.type(screen.getByLabelText('账号密码'), 'synthetic');

    await user.clear(screen.getByLabelText('测试邮箱'));

    expect(screen.getByLabelText('账号密码')).toHaveValue('');
  });

  it('仅保留刷新凭据 → 提示刷新并可直接退出，不显示密码表单', async () => {
    const user = userEvent.setup();
    const send = installTestEnvironment();
    send.mockResolvedValueOnce({ signedIn: false, needsRefresh: true, sessionId: 'expired' });
    render(<CloudBaseSection />);

    await user.click(screen.getByRole('button', { name: '查看本机登录状态' }));

    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('登录状态待刷新'));
    expect(screen.getByRole('button', { name: '退出本机' })).toBeEnabled();
    expect(screen.queryByLabelText('账号密码')).not.toBeInTheDocument();
  });

  it('另一个首页退出 → 旧表单立即清除邮箱、验证码和密码', async () => {
    const user = userEvent.setup();
    const send = installTestEnvironment();
    render(<><section aria-label="旧首页"><CloudBaseSection /></section><section aria-label="新首页"><CloudBaseSection /></section></>);
    const old = within(screen.getByRole('region', { name: '旧首页' }));
    const current = within(screen.getByRole('region', { name: '新首页' }));
    await user.click(old.getByRole('button', { name: '允许访问测试环境' }));
    await user.type(await old.findByLabelText('测试邮箱'), 'x@example.invalid');
    send.mockResolvedValueOnce({ codeSent: true });
    await user.click(old.getByRole('button', { name: '发送注册验证码' }));
    await user.type(await old.findByLabelText('邮箱验证码'), '123456');
    await user.type(await old.findByLabelText('账号密码'), 'synthetic');

    send.mockResolvedValueOnce({ sessionId: 'active', signedIn: true });
    await user.click(current.getByRole('button', { name: '查看本机登录状态' }));
    await user.click(await current.findByRole('button', { name: '退出本机' }));

    await waitFor(() => expect(old.queryByLabelText('测试邮箱')).not.toBeInTheDocument());
    expect(old.queryByLabelText('邮箱验证码')).not.toBeInTheDocument();
    expect(old.queryByLabelText('账号密码')).not.toBeInTheDocument();
  });

  it('切到邮箱取码 → 旧表单清空', async () => {
    const user = userEvent.setup();
    const send = installTestEnvironment();
    render(<CloudBaseSection />);
    await user.click(screen.getByRole('button', { name: '允许访问测试环境' }));
    await user.type(await screen.findByLabelText('测试邮箱'), 'x@example.invalid');
    send.mockResolvedValueOnce({ codeSent: true });
    await user.click(screen.getByRole('button', { name: '发送注册验证码' }));
    await user.type(await screen.findByLabelText('邮箱验证码'), '123456');
    await user.type(screen.getByLabelText('账号密码'), 'synthetic');

    act(() => { document.dispatchEvent(new Event('visibilitychange')); });

    expect(await screen.findByText('尚未检查本机登录状态')).toBeVisible();
    expect(screen.queryByLabelText('测试邮箱')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('账号密码')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('邮箱验证码')).not.toBeInTheDocument();
  });

  it('返回后已有验证码 → 重新确认权限即可注册，不重复发送验证码', async () => {
    const user = userEvent.setup();
    const send = installTestEnvironment();
    render(<CloudBaseSection />);
    await user.click(screen.getByRole('button', { name: '允许访问测试环境' }));
    await user.type(await screen.findByLabelText('测试邮箱'), 'x@example.invalid');
    send.mockResolvedValueOnce({ signedIn: true, sessionId: 'x' });

    await user.click(screen.getByRole('button', { name: '已有注册验证码' }));
    await user.type(await screen.findByLabelText('邮箱验证码'), '123456');
    await user.type(screen.getByLabelText('账号密码'), 'synthetic');
    await user.click(screen.getByRole('button', { name: '注册并登录' }));

    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('已登录'));
    expect(send.mock.calls.map(([message]) => message.action)).toEqual(['status', 'signUp']);
  });
});
