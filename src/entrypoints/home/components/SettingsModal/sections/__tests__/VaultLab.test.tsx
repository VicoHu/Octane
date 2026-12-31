import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { VaultLab } from '../VaultLab';

beforeEach(() => {
  vi.stubGlobal('indexedDB', new IDBFactory());
  // 单页顺序操作，真实多页锁在打包扩展中另测。
  Object.defineProperty(navigator, 'locks', { configurable: true, value: {
    request: (_key: string, run: unknown, next: () => Promise<unknown>) =>
      typeof run === 'function' ? run() : next(),
  } });
});

afterEach(() => {
  Reflect.deleteProperty(navigator, 'locks');
  vi.unstubAllGlobals();
});

describe('离线合成资料库', () => {
  it('切回原账号仍可看到其授权后的待传，其他账号不显示该队列', async () => {
    const user = userEvent.setup();
    render(<VaultLab />);
    await user.click(screen.getByRole('button', { name: '模拟登录 X' }));
    await user.click(await screen.findByRole('button', { name: '确认离线入队' }));
    await user.type(screen.getByLabelText('实验主密码'), 'synthetic-password');
    await user.click(screen.getByRole('button', { name: '保存合成样本' }));

    expect(await screen.findByText('X · 6 条记录 · 1 笔待传')).toBeVisible();
    await user.click(screen.getByRole('button', { name: '模拟登录 Y' }));
    expect(await screen.findByText('Y · 0 条记录 · 0 笔待传')).toBeVisible();
    await user.click(screen.getByRole('button', { name: '模拟登录 X' }));
    expect(await screen.findByText('X · 6 条记录 · 1 笔待传')).toBeVisible();
  });

  it('另一页切换资料库后，旧页面立即清除状态和输入', async () => {
    const user = userEvent.setup();
    render(<><VaultLab /><VaultLab /></>);
    await user.click(screen.getAllByRole('button', { name: '模拟登录 X' })[0]!);
    await user.type(await screen.findByLabelText('实验主密码'), 'synthetic');

    await user.click(screen.getAllByRole('button', { name: '模拟登录 Y' })[1]!);

    expect(await screen.findByText('Y · 0 条记录 · 0 笔待传')).toBeVisible();
    await waitFor(() => expect(screen.queryByText('X · 0 条记录 · 0 笔待传')).not.toBeInTheDocument());
    expect(screen.getByLabelText('实验主密码')).toHaveValue('');
  });

  it('保存时页面隐藏 → 密码框和迟到的失败提示均不再显示', async () => {
    const user = userEvent.setup();
    render(<VaultLab />);
    const login = screen.getByRole('button', { name: '模拟登录 X' });
    await user.click(login);
    await user.type(await screen.findByLabelText('实验主密码'), 'synthetic-password');
    await user.click(screen.getByRole('button', { name: '保存合成样本' }));
    await screen.findByText('X · 6 条记录 · 0 笔待传');

    await user.type(screen.getByLabelText('实验主密码'), 'other-password');
    await user.click(screen.getByRole('button', { name: '保存合成样本' }));
    // 生命周期由浏览器发起，用户交互库不提供切换文档可见性的操作。
    act(() => { document.dispatchEvent(new Event('visibilitychange')); });
    await waitFor(() => expect(login).toBeEnabled());

    expect(screen.queryByLabelText('实验主密码')).not.toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});
