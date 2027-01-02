// @vitest-environment node
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { IDBFactory } from 'fake-indexeddb';
import { describe, expect, it, vi } from 'vitest';

function setup(session = '测试会话', supported: boolean | 'unconfirmed' = true) {
  const state = { octaneP0Device: crypto.randomUUID(), octaneP0Session: session, octaneP0Confirmed: false };
  const local = {
    setAccessLevel: supported === 'unconfirmed' ? vi.fn() : supported ? vi.fn().mockResolvedValue(undefined) : undefined,
    get: vi.fn(async () => ({ ...state })),
    set: vi.fn(async data => { Object.assign(state, data); }),
    remove: vi.fn(async keys => { for (const key of keys) Reflect.deleteProperty(state, key); }),
  };
  const network = vi.fn<typeof fetch>().mockImplementation(async () => Response.json({ ok: true }));
  const identity = { getRedirectURL: () => 'https://example.invalid/octane', launchWebAuthFlow: vi.fn() };
  const indexedDB = new IDBFactory();
  function restart() {
    const context = {
      chrome: { storage: { local }, identity, runtime: { id: '测试扩展' } },
      self: { origin: '测试来源' }, fetch: network, indexedDB, AbortSignal, crypto, btoa, TextEncoder, URLSearchParams,
      octaneTrial: undefined as unknown as (action: string, code?: string) => Promise<{ ok: boolean; status?: number }>,
    };
    runInNewContext(readFileSync(new URL('../extension/worker.js', import.meta.url), 'utf8'), context);
    return context.octaneTrial;
  }
  return { run: restart(), restart, network, local, identity, indexedDB };
}

function paths(network: ReturnType<typeof setup>['network']) {
  return network.mock.calls.map(([url]) => new URL(String(url)).pathname);
}

function startLogin(loseExchange = false) {
  const fixture = setup('');
  const { network, identity } = fixture;
  function queueLogin(lost = false) {
    network.mockResolvedValueOnce(Response.json({ tx: 'A'.repeat(43) }));
    if (lost) network.mockRejectedValueOnce(new Error('兑换响应丢失'));
    else network.mockResolvedValueOnce(Response.json({ session: 'B'.repeat(43) }));
  }
  queueLogin(loseExchange);
  identity.launchWebAuthFlow.mockImplementation(async () => {
    const { state } = JSON.parse(String(network.mock.calls.at(-1)?.[1]?.body));
    return identity.getRedirectURL() + '?state=' + state + '&code=' + 'A'.repeat(43);
  });
  return { ...fixture, queueLogin };
}

describe('隔离扩展后台 — 同一设备的请求顺序', () => {
  it('用户单独核验邮箱 → 验证码只发到固定验码入口，禁止持久化，仍未同意上传', async () => {
    const { run, network, local } = setup();
    network.mockResolvedValueOnce(Response.json({ seconds: 600 }));

    await expect(run('challenge')).resolves.toEqual({ ok: true, seconds: 600 });
    await expect(run('verify', '不是验证码')).resolves.toMatchObject({ ok: false });
    await expect(run('verify', '1'.repeat(6))).resolves.toEqual({ ok: true });
    await expect(run('write')).resolves.toMatchObject({ ok: false });

    expect(paths(network)).toEqual(['/challenge', '/verify']);
    expect(Object.keys(JSON.parse(String(network.mock.calls[1]?.[1]?.body))).sort()).toEqual(['code', 'deviceId']);
    expect(local.set).not.toHaveBeenCalled();
  });

  it('另一实例仍在轮换 → 提示稍后重试，不能清理当前会话', async () => {
    const { run, network, local } = setup();
    network.mockResolvedValueOnce(new Response(null, { status: 409 }));

    await expect(run('refresh')).resolves.toEqual({ ok: false, status: 409 });
    await expect(run('status')).resolves.toMatchObject({ signedIn: true });
    expect(local.remove).not.toHaveBeenCalled();
  });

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
    expect(JSON.parse(String(network.mock.calls[0]?.[1]?.body)).requestId).toMatch(/^[a-f0-9-]{36}$/);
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
    expect(local.remove).toHaveBeenCalledWith(['octaneP0Session', 'octaneP0Confirmed', 'octaneP0Pending']);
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

    expect(paths(network)).toEqual(['/refresh', '/start']);
  });

  it('兑换后先落盘，设备激活成功才显示已登录', async () => {
    const { run, network, local } = startLogin();

    await expect(run('login')).resolves.toEqual({ ok: true });

    expect(paths(network)).toEqual(['/start', '/exchange', '/activate']);
    expect(local.set.mock.invocationCallOrder[0]).toBeLessThan(network.mock.invocationCallOrder[2]!);
    await expect(run('status')).resolves.toMatchObject({ signedIn: true });
  });

  it.each(['兑换响应丢失', '首次保存失败'])('%s → 不激活设备，重启后可重新登录', async fault => {
    const { run, restart, network, local, queueLogin } = startLogin(fault === '兑换响应丢失');
    if (fault === '首次保存失败') local.set.mockRejectedValueOnce(new Error(fault));

    await expect(run('login')).resolves.toMatchObject({ ok: false });
    const resumed = restart();
    await expect(resumed('status')).resolves.toMatchObject({ signedIn: false });
    expect(paths(network)).toEqual(['/start', '/exchange']);

    queueLogin();
    await expect(resumed('login')).resolves.toEqual({ ok: true });
    expect(paths(network).slice(2)).toEqual([
      '/start', '/exchange', '/activate',
    ]);
    await expect(resumed('write')).resolves.toMatchObject({ ok: false, status: 403 });
  });

  it.each(['激活响应丢失', '激活后写回失败'])('%s → 重启后不承认登录，只续办已保存的激活', async fault => {
    const { run, restart, network, identity, local } = startLogin();
    if (fault === '激活响应丢失') network.mockRejectedValueOnce(new Error(fault));
    else local.set.mockImplementationOnce(local.set.getMockImplementation()!).mockRejectedValueOnce(new Error(fault));

    await expect(run('login')).resolves.toMatchObject({ ok: false });
    const resumed = restart();
    await expect(resumed('status')).resolves.toMatchObject({ signedIn: false, pending: true });
    await expect(resumed('confirm')).resolves.toMatchObject({ ok: false });
    await expect(resumed('login')).resolves.toEqual({ ok: true });

    expect(identity.launchWebAuthFlow).toHaveBeenCalledTimes(1);
    expect(paths(network)).toEqual([
      '/start', '/exchange', '/activate', '/activate',
    ]);
    await expect(resumed('status')).resolves.toMatchObject({ signedIn: true, pending: false });
    await expect(resumed('write')).resolves.toMatchObject({ ok: false, status: 403 });
  });

  it('续办时服务端已无预留 → 丢弃旧标记，允许再次打开登录页', async () => {
    const { run, network } = startLogin();
    network.mockResolvedValueOnce(new Response(null, { status: 401 }));

    await expect(run('login')).resolves.toMatchObject({ ok: false, reauthenticate: true });
    await expect(run('status')).resolves.toMatchObject({ signedIn: false, pending: false });
    await run('login');

    expect(paths(network).at(-1)).toBe('/start');
  });

  it.each([false, 'unconfirmed'] as const)('浏览器无法确认受限存储（%s） → 提示升级，无会话读写或云请求', async supported => {
    const { run, local, network } = setup('测试会话', supported);

    const result = await run('login');

    expect(result).toMatchObject({ ok: false, status: 403, upgradeRequired: true });
    expect(local.get).not.toHaveBeenCalled();
    expect(local.set).not.toHaveBeenCalled();
    expect(network).not.toHaveBeenCalled();
  });

  it('退出时删除存储项失败 → 覆盖旧凭据后继续远程撤销', async () => {
    const { run, network, local } = setup();
    local.remove.mockRejectedValueOnce(new Error('删除失败'));

    await expect(run('revoke')).resolves.toEqual({ ok: true });

    expect(network).toHaveBeenCalledTimes(1);
    await expect(run('status')).resolves.toMatchObject({ signedIn: false });
    await expect(run('read')).resolves.toMatchObject({ ok: false });
  });

  it('本机删除与覆盖都失败 → 仍请求撤销，明确报告本机未清理并阻止后续同步', async () => {
    const { run, network, local } = setup();
    local.remove.mockRejectedValue(new Error('删除失败'));
    local.set.mockRejectedValue(new Error('覆盖失败'));

    await expect(run('revoke')).resolves.toMatchObject({ ok: false, storageError: true, remoteRevoked: true });

    await expect(run('status')).resolves.toMatchObject({ signedIn: false, storageError: true });
    await expect(run('confirm')).resolves.toMatchObject({ ok: false });
    expect(network).toHaveBeenCalledTimes(1);
  });

  it('断网退出且删除和覆盖均失败 → 重启后旧授权不能出站，重试退出可解除阻止', async () => {
    const { run, restart, network, local } = setup();
    await run('confirm');
    const active = restart();
    await expect(active('write')).resolves.toEqual({ ok: true });
    network.mockClear();
    local.remove.mockRejectedValueOnce(new Error('删除失败'));
    local.set.mockRejectedValueOnce(new Error('覆盖失败'));
    network.mockRejectedValueOnce(new Error('网络中断'));

    await expect(active('revoke')).resolves.toMatchObject({ ok: false, localCleared: false, remoteRevoked: false });
    const resumed = restart();

    await expect(resumed('status')).resolves.toMatchObject({ signedIn: false, storageError: true });
    for (const action of ['login', 'confirm', 'refresh', 'read', 'write']) {
      await expect(resumed(action)).resolves.toMatchObject({ ok: false, storageError: true });
    }
    expect(network).toHaveBeenCalledTimes(1);
    await expect(resumed('revoke')).resolves.toEqual({ ok: true });
    expect(paths(network)[1]).toBe('/revoke');
    await expect(restart()('status')).resolves.toMatchObject({ signedIn: false, pending: false });
  });

  it('退出时清理了凭据但标记未能解除 → 重启后可重试本机清理，远程状态仍未知', async () => {
    const { run, restart, network, local, indexedDB } = setup();
    const remove = local.remove.getMockImplementation()!;
    local.remove.mockImplementationOnce(async keys => {
      await remove(keys);
      vi.spyOn(indexedDB, 'open').mockImplementationOnce(() => { throw new Error('存储中断'); });
    });
    network.mockRejectedValueOnce(new Error('网络中断'));
    await expect(run('revoke')).resolves.toMatchObject({ ok: false, storageError: true, remoteRevoked: false });

    const resumed = restart();
    await expect(resumed('status')).resolves.toMatchObject({ signedIn: false, storageError: true });
    await expect(resumed('revoke')).resolves.toMatchObject({ ok: false, localCleared: true, remoteRevoked: false });

    await expect(restart()('status')).resolves.toMatchObject({ signedIn: false, pending: false });
    expect(network).toHaveBeenCalledTimes(1);
  });

  it.each(['同步异常', '异步拒绝'])('扩展存储%s且标记不可用 → 退出如实报告本机和远程均未完成', async fault => {
    const { run, network, local, indexedDB } = setup();
    vi.spyOn(indexedDB, 'open').mockImplementation(() => { throw new Error('标记不可读写'); });
    if (fault === '同步异常') local.get.mockImplementation(() => { throw new Error(fault); });
    else local.get.mockRejectedValue(new Error(fault));
    local.remove.mockRejectedValue(new Error('删除失败'));
    local.set.mockRejectedValue(new Error('覆盖失败'));

    await expect(run('status')).resolves.toMatchObject({ signedIn: false, storageError: true });
    expect(local.get).not.toHaveBeenCalled();
    await expect(run('revoke')).resolves.toMatchObject({
      ok: false, localCleared: false, remoteRevoked: false, storageError: true,
    });

    await expect(run('refresh')).resolves.toMatchObject({ ok: false, storageError: true });
    expect(network).not.toHaveBeenCalled();
  });

  it('断网时退出 → 立即清除本机授权，明确远程撤销未确认', async () => {
    const { run, network } = setup();
    network.mockRejectedValueOnce(new Error('网络中断'));

    await expect(run('revoke')).resolves.toMatchObject({ ok: false, localCleared: true, remoteRevoked: false });

    await expect(run('status')).resolves.toMatchObject({ signedIn: false });
    await expect(run('refresh')).resolves.toMatchObject({ ok: false, status: 401 });
    expect(network).toHaveBeenCalledTimes(1);
  });

  it('刷新中断后排队的退出 → 本机已清理，远端撤销未确认', async () => {
    const { run, network } = setup();
    network.mockRejectedValueOnce(new Error('刷新应答中断'));

    const [refresh, exit] = await Promise.all([run('refresh'), run('revoke')]);

    expect(refresh).toMatchObject({ reauthenticate: true });
    expect(exit).toMatchObject({ ok: false, localCleared: true, remoteRevoked: false });
    expect(network).toHaveBeenCalledTimes(1);
  });
});
