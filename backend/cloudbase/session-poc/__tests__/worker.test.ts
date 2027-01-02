// @vitest-environment node
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { describe, expect, it, vi } from 'vitest';

function setup(session = '测试会话') {
  const state = { octaneP0Device: crypto.randomUUID(), octaneP0Session: session, octaneP0Confirmed: false };
  const local = {
    setAccessLevel: vi.fn().mockResolvedValue(undefined),
    get: async () => ({ ...state }),
    set: vi.fn(async data => { Object.assign(state, data); }),
    remove: vi.fn(async keys => { for (const key of keys) Reflect.deleteProperty(state, key); }),
  };
  const network = vi.fn<typeof fetch>().mockImplementation(async () => Response.json({ ok: true }));
  const identity = { getRedirectURL: () => 'https://example.invalid/octane', launchWebAuthFlow: vi.fn() };
  const context = {
    chrome: { storage: { local }, identity, runtime: { id: '测试扩展' } },
    self: { origin: '测试来源' }, fetch: network, AbortSignal, crypto, btoa, TextEncoder, URLSearchParams,
    octaneTrial: undefined as unknown as (action: string) => Promise<{ ok: boolean; status?: number }>,
  };
  runInNewContext(readFileSync(new URL('../extension/worker.js', import.meta.url), 'utf8'), context);
  return { run: context.octaneTrial, network, local, identity };
}

describe('隔离扩展后台 — 同一设备的请求顺序', () => {
  it('重复登录 → 保留旧绑定且不再发起新交易', async () => {
    const { run, network } = setup();

    await expect(run('login')).resolves.toMatchObject({ ok: false, status: 409 });
    expect(network).not.toHaveBeenCalled();
  });

  it('相邻刷新只发一次请求 → 不跨过退出合并', async () => {
    const { run, network } = setup();

    const [first, second, exit, after] = await Promise.all([
      run('refresh'), run('refresh'), run('revoke'), run('refresh'),
    ]);

    expect([first.ok, second.ok, exit.ok, after.status]).toEqual([true, true, true, 401]);
    expect(network).toHaveBeenCalledTimes(2);
  });

  it('查询状态穿插于同一轮刷新中 → 保持单次轮换', async () => {
    const { run, network } = setup();

    await Promise.all([run('refresh'), run('status'), run('refresh')]);

    expect(network).toHaveBeenCalledTimes(1);
  });

  it('已确认的会话刷新遭拒 → 清除凭据与授权，明确要求重新登录', async () => {
    const { run, network, local } = setup();
    await run('confirm');
    network.mockResolvedValueOnce(new Response(null, { status: 403 }));

    await expect(run('refresh')).resolves.toEqual({ ok: false, status: 403, reauthenticate: true });

    await expect(run('status')).resolves.toMatchObject({ signedIn: false });
    expect(local.remove).toHaveBeenCalledWith(['octaneP0Session', 'octaneP0Confirmed']);
    await expect(run('write')).resolves.toMatchObject({ ok: false, status: 401 });
    expect(network).toHaveBeenCalledTimes(2);
  });

  it('登录后尚未确认同步 → 读写均在发起网络请求前被拒绝', async () => {
    const { run, network } = setup();

    for (const command of ['read', 'write']) {
      await expect(run(command)).resolves.toEqual({ ok: false, status: 403 });
    }
    expect(network).not.toHaveBeenCalled();
  });

  it('登录回调的目标不匹配 → 不兑换短码或保存会话', async () => {
    const { run, local, network, identity } = setup('');
    network.mockResolvedValueOnce(Response.json({ tx: 'A'.repeat(43) }));
    identity.launchWebAuthFlow.mockImplementation(async () => {
      const { state } = JSON.parse(String(network.mock.calls[0]![1]?.body));
      return 'https://example.invalid/octane/other?state=' + state + '&code=' + 'A'.repeat(43);
    });

    await expect(run('login')).resolves.toEqual({ ok: false, status: 403 });

    expect(identity.launchWebAuthFlow).toHaveBeenCalledTimes(1);
    expect(network).toHaveBeenCalledTimes(1);
    expect(local.set).not.toHaveBeenCalled();
  });

  it('刷新响应丢失 → 本机停用旧会话，允许重新发起登录', async () => {
    const { run, network } = setup();
    network.mockRejectedValueOnce(new Error('响应丢失'));

    await expect(run('refresh')).resolves.toMatchObject({ ok: false, reauthenticate: true });
    await run('login');

    expect(network.mock.calls.map(([url]) => new URL(String(url)).pathname)).toEqual(['/refresh', '/start']);
  });
});
