// @vitest-environment node
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { describe, expect, it, vi } from 'vitest';

function loggedIn() {
  const state = { octaneP0Device: crypto.randomUUID(), octaneP0Session: '测试会话' };
  const local = {
    setAccessLevel: vi.fn().mockResolvedValue(undefined),
    get: async () => ({ ...state }),
    remove: async () => { state.octaneP0Session = ''; },
  };
  const network = vi.fn(async () => Response.json({ ok: true }));
  const context = {
    chrome: { storage: { local }, identity: { getRedirectURL: () => 'https://example.invalid/octane' } },
    fetch: network, AbortSignal, crypto, btoa, TextEncoder,
    octaneTrial: undefined as unknown as (action: string) => Promise<{ ok: boolean; status?: number }>,
  };
  runInNewContext(readFileSync(new URL('../extension/worker.js', import.meta.url), 'utf8'), context);
  return { run: context.octaneTrial, network };
}

describe('隔离扩展后台 — 同一设备的请求顺序', () => {
  it('重复登录 → 保留旧绑定且不再发起新交易', async () => {
    const { run, network } = loggedIn();

    await expect(run('login')).resolves.toMatchObject({ ok: false, status: 409 });
    expect(network).not.toHaveBeenCalled();
  });

  it('相邻刷新只发一次请求 → 不跨过退出合并', async () => {
    const { run, network } = loggedIn();

    const [first, second, exit, after] = await Promise.all([
      run('refresh'), run('refresh'), run('revoke'), run('refresh'),
    ]);

    expect([first.ok, second.ok, exit.ok, after.status]).toEqual([true, true, true, 401]);
    expect(network).toHaveBeenCalledTimes(2);
  });
});
