import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CloudBaseSection } from '../CloudBaseSection';

afterEach(() => vi.unstubAllGlobals());

function installTestEnvironment() {
  const sendMessage = vi.fn(async ({ action }: { action: string }): Promise<Record<string, unknown>> => ({
    signedIn: action === 'signIn', sessionId: 'current',
  }));
  vi.stubGlobal('chrome', {
    permissions: { request: async () => true },
    runtime: {
      getManifest: () => ({ optional_host_permissions: ['https://octane-test.api.tcloudbasegateway.com/*'] }),
      sendMessage,
    },
  });
  return sendMessage;
}

describe('CloudBase 实验设置', () => {
  it('拒绝权限 → 仍可仅在本机使用，不发送认证请求', async () => {
    const user = userEvent.setup();
    const request = vi.fn(async () => false);
    const sendMessage = vi.fn();
    vi.stubGlobal('chrome', {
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

  it('找回密码重置后回到登录，不能默认开启同步', async () => {
    const user = userEvent.setup();
    const send = installTestEnvironment();
    render(<CloudBaseSection />);
    await user.click(screen.getByRole('button', { name: '允许访问测试环境' }));
    send.mockResolvedValueOnce({ codeSent: true })
      .mockResolvedValueOnce({ signedIn: false, sessionId: 'current', reset: true });
    await user.type(await screen.findByLabelText('测试邮箱'), 'x@example.invalid');

    await user.click(screen.getByRole('button', { name: '发送找回验证码' }));
    await user.type(await screen.findByLabelText('邮箱验证码'), '123456');
    await user.type(screen.getByLabelText('新账号密码'), 'synthetic');
    await user.click(screen.getByRole('button', { name: '重置密码' }));

    expect(send.mock.calls.map(([message]) => message.action)).toEqual(['status', 'recoveryCode', 'resetPassword']);
    expect(await screen.findByRole('status')).toHaveTextContent('密码已重置，请重新登录');
  });

  it('本机演练不要求云权限，测试环境域名由打包配置限定', () => {
    const request = vi.fn();
    vi.stubGlobal('chrome', {
      permissions: { request },
      runtime: { getManifest: () => ({ optional_host_permissions: ['https://octane-p0.invalid/*'] }) },
    });

    render(<CloudBaseSection />);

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
});
