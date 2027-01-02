// @vitest-environment node
import { randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { DatabaseSync } from 'node:sqlite';
import { join } from 'node:path';
import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { devices, SessionBusy } from '../devices.mts';
import { StateStore } from '../store.mts';

function setup() {
  const dir = mkdtempSync(join(tmpdir(), 'octane-bff-'));
  const key = randomBytes(32);
  const upstream = {
    identity: vi.fn().mockResolvedValue({ sub: '甲', email: 'a@example.invalid' }),
    rotate: vi.fn().mockImplementation(async () => ({
      access: crypto.randomUUID(), refresh: crypto.randomUUID(), sdkDevice: '网页',
    })),
    logout: vi.fn().mockResolvedValue(undefined),
    challenge: vi.fn().mockResolvedValue({ id: '上游交易', seconds: 600 }),
    verify: vi.fn().mockResolvedValue(undefined),
    rpc: vi.fn().mockResolvedValue({ ok: true }),
  };
  const handles: StateStore[] = [];
  function open() {
    const store = new StateStore(join(dir, 'db'), key, '独立测试');
    handles.push(store);
    return devices(store, upstream);
  }
  onTestFinished(() => {
    vi.useRealTimers();
    for (const store of handles) store.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const service = open();
  const device = crypto.randomUUID();
  const tokens = { access: '合成访问', refresh: '合成刷新', sdkDevice: '网页' };
  async function login() {
    const id = await service.reserve(device, tokens);
    await service.activate(id, device);
    return id;
  }
  return { service, upstream, device, tokens, login, open, path: join(dir, 'db') };
}

describe('登录与邮箱证明 — 云业务默认关闭', () => {
  it('登录后服务重启 → 会话仍能发起邮箱验证，未验码不能确认或触发读写', async () => {
    const { login, device, open, upstream } = setup();
    const session = await login();
    const restarted = open();

    for (const action of ['confirm', 'read', 'write'] as const) {
      await expect(restarted.run(session, device, action)).rejects.toThrow();
    }
    await expect(restarted.run(session, device, 'challenge')).resolves.toEqual({ seconds: 600 });
    expect(upstream.rpc).not.toHaveBeenCalled();
  });
});

it('官方验码成功后重开服务 → 仍须另行确认，首次确认才登记并允许业务请求', async () => {
  const { service, login, upstream, open, device } = setup();
  const session = await login();
  await service.run(session, device, 'challenge');

  await expect(open().run(session, device, 'verify', '合成输入')).resolves.toEqual({ ok: true });
  expect(upstream.verify).toHaveBeenCalledWith('上游交易', '合成输入');
  await expect(service.run(session, device, 'write')).rejects.toThrow();
  expect(upstream.rpc).not.toHaveBeenCalled();
  await open().run(session, device, 'confirm');
  await service.run(session, device, 'write');

  expect(upstream.rpc.mock.calls.map(call => call[3])).toEqual(['enroll', 'confirm', 'write']);
  const [, binding, proof] = upstream.rpc.mock.calls[0]!;
  expect(binding).not.toBe(device);
  expect(proof).not.toBe(session);
  expect(upstream.rpc.mock.calls[2]!.slice(1, 3)).toEqual([binding, proof]);
});

it('两个实例同时请求验证码 → 同一地址仅发一次，六十秒后才能再发', async () => {
  const { login, device, open, upstream } = setup();
  const session = await login();

  vi.useFakeTimers();
  const results = await Promise.allSettled([open(), open()].map(s => s.run(session, device, 'challenge')));

  expect(results.filter(r => r.status === 'fulfilled')).toHaveLength(1);
  await vi.advanceTimersByTimeAsync(59_999);
  await expect(open().run(session, device, 'challenge')).rejects.toThrow();
  expect(upstream.challenge).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(1);
  await expect(open().run(session, device, 'challenge')).resolves.toEqual({ seconds: 600 });
  expect(upstream.challenge).toHaveBeenCalledTimes(2);
});

it('两个服务实例同时验码且上游拒绝 → 同一交易只校验一次，未产生证明', async () => {
  const { login, device, open, upstream, service } = setup();
  const session = await login();
  await service.run(session, device, 'challenge');
  upstream.verify.mockRejectedValue(new Error('已过期'));

  await Promise.allSettled([service, open()].map(s => s.run(session, device, 'verify', '合成输入')));

  expect(upstream.verify).toHaveBeenCalledTimes(1);
  await expect(service.run(session, device, 'confirm')).rejects.toThrow();
  expect(upstream.rpc).not.toHaveBeenCalled();
});

it('验码后观察到邮箱变更 → 当前会话永久失效，地址换回也须重登', async () => {
  const { service, login, device, upstream, open } = setup();
  const id = await login();
  await service.run(id, device, 'challenge');
  await service.run(id, device, 'verify', '合成输入');
  upstream.identity.mockResolvedValueOnce({ sub: '甲', email: 'b@example.invalid' });

  await expect(service.run(id, device, 'confirm')).rejects.toThrow();
  await expect(open().run(id, device, 'confirm')).rejects.toThrow();
  expect(upstream.rpc).not.toHaveBeenCalled();
});

it('退出时即使上游撤销响应中断 → 不能报告成功，重启后旧会话也不可用', async () => {
  const { service, login, device, upstream, open } = setup();
  const id = await login();
  await service.run(id, device, 'challenge');
  await service.run(id, device, 'verify', '合成输入');
  await service.run(id, device, 'confirm');
  upstream.rpc.mockRejectedValueOnce(new Error('中断'));

  await expect(service.run(id, device, 'revoke')).rejects.toThrow();
  await expect(open().run(id, device, 'read')).rejects.toThrow();
  expect(upstream.rpc.mock.calls.at(-1)?.[3]).toBe('revoke');
  expect(upstream.logout).toHaveBeenCalledOnce();
});

it('刷新已提交但响应丢失 → 另一实例收到相同请求号不再轮换', async () => {
  const { service, login, device, upstream, open } = setup();
  const id = await login();
  const request = crypto.randomUUID();
  upstream.rotate.mockClear();

  await service.run(id, device, 'refresh', request);
  await expect(open().run(id, device, 'refresh', request)).resolves.toEqual({ ok: true });

  expect(upstream.rotate).toHaveBeenCalledTimes(1);
});

it('同设备同账号重登 → 旧会话停用，新会话须重新验码和确认', async () => {
  const { service, login, device, upstream, open } = setup();
  const old = await login();
  await service.run(old, device, 'challenge');
  await service.run(old, device, 'verify', '合成输入');
  await service.run(old, device, 'confirm');

  const id = await login();

  await expect(open().run(old, device, 'write')).rejects.toThrow();
  await expect(open().run(id, device, 'read')).rejects.toThrow();
  expect(upstream.rpc.mock.calls.at(-1)?.[3]).toBe('revoke');
});

it('预留落盘后退出 → 即使迟到的激活随后到达也不能恢复会话', async () => {
  const { service, device, tokens, open, upstream } = setup();
  const id = await service.reserve(device, tokens);

  const pending = Promise.withResolvers<object>();
  upstream.identity.mockReturnValueOnce(pending.promise);
  const activation = service.activate(id, device);
  await expect(open().run(id, device, 'revoke')).resolves.toEqual({ ok: true });
  pending.resolve({ sub: '甲', email: 'a@example.invalid' });
  await expect(activation).rejects.toThrow();
  expect(upstream.logout).toHaveBeenCalledOnce();
  expect(upstream.rpc).not.toHaveBeenCalled();
});

it.each(['成功', '失败'])('旧请求核验迟到%s → 不能清掉在此期间完成轮换的新版本', async outcome => {
  const { service, login, device, upstream, open } = setup();
  const id = await login();
  const delayed = Promise.withResolvers<object>();
  upstream.identity.mockReturnValueOnce(delayed.promise);
  const old = service.run(id, device, 'challenge');
  await open().run(id, device, 'refresh', crypto.randomUUID());

  if (outcome === '成功') {
    delayed.resolve({ sub: '甲', email: 'a@example.invalid' });
    await expect(old).rejects.toBeInstanceOf(SessionBusy);
  } else {
    delayed.reject(new Error('旧请求超时'));
    await expect(old).rejects.toThrow('请求已失效');
  }

  await expect(open().run(id, device, 'challenge')).resolves.toEqual({ seconds: 600 });
});

it('轮换期间退出 → 远程结果不能报成功，迟到的新凭据立即退出', async () => {
  const { service, login, device, upstream, open } = setup();
  const id = await login();
  const entered = Promise.withResolvers<void>();
  const pending = Promise.withResolvers<object>();
  upstream.rotate.mockImplementationOnce(() => { entered.resolve(); return pending.promise; });
  const refresh = service.run(id, device, 'refresh', crypto.randomUUID());
  await entered.promise;
  const result = await Promise.allSettled([open().run(id, device, 'revoke')]);

  const next = { access: '迟到访问', refresh: '迟到刷新', sdkDevice: '网页' };
  pending.resolve(next);
  await expect(refresh).rejects.toThrow();

  expect(result[0]?.status).toBe('rejected');
  expect(upstream.logout).toHaveBeenCalledWith(next);
  await expect(open().run(id, device, 'challenge')).rejects.toThrow();
});

it('同一刷新请求并发到达两个实例 → 一次轮换，两次得到相同结果', async () => {
  const { service, login, device, upstream, open } = setup();
  const id = await login();
  const request = crypto.randomUUID();
  upstream.rotate.mockClear();

  const results = await Promise.all([service, open()].map(item => item.run(id, device, 'refresh', request)));

  expect(results).toEqual([{ ok: true }, { ok: true }]);
  expect(upstream.rotate).toHaveBeenCalledOnce();
});

it.each(['验码前', '上游响应前'])('验证码在%s到达有效期 → 不登记设备', async stage => {
  const { service, login, device, upstream } = setup();
  const id = await login();
  vi.useFakeTimers();
  await service.run(id, device, 'challenge');
  if (stage === '验码前') await vi.advanceTimersByTimeAsync(600_000);
  else upstream.verify.mockImplementationOnce(() => vi.advanceTimersByTimeAsync(600_000));

  await expect(service.run(id, device, 'verify', '合成输入')).rejects.toThrow();

  expect(upstream.verify).toHaveBeenCalledTimes(stage === '验码前' ? 0 : 1);
  await expect(service.run(id, device, 'confirm')).rejects.toThrow();
  expect(upstream.rpc).not.toHaveBeenCalled();
});

it('刷新期间宿主进程休眠至占用到期 → 迟到的轮换不能恢复旧授权', async () => {
  const { service, login, device, upstream, open } = setup();
  const id = await login();
  vi.useFakeTimers();
  const next = { access: '迟到访问', refresh: '迟到刷新', sdkDevice: '网页' };
  upstream.rotate.mockImplementationOnce(async () => {
    await vi.advanceTimersByTimeAsync(60_000);
    return next;
  });

  await expect(service.run(id, device, 'refresh', crypto.randomUUID())).rejects.toThrow();

  expect(upstream.logout).toHaveBeenCalledWith(next);
  await expect(open().run(id, device, 'challenge')).rejects.toThrow();
});

it('未兑换的预留到期后重启 → 清理器只退出一次上游，不能再次激活', async () => {
  const { service, device, tokens, open, upstream } = setup();
  vi.useFakeTimers();
  const id = await service.reserve(device, tokens);
  await vi.advanceTimersByTimeAsync(30_000);

  await Promise.all([open().expire(), open().expire()]);

  expect(upstream.logout).toHaveBeenCalledOnce();
  await expect(service.activate(id, device)).rejects.toThrow();
});

it('已核对身份但预留写入失败 → 退出新上游会话，避免留下无法回收的凭据', async () => {
  const { service, upstream, device, tokens, path } = setup();
  const db = new DatabaseSync(path);
  try {
    db.exec('CREATE TRIGGER hold BEFORE INSERT ON states BEGIN SELECT RAISE(IGNORE); END');
  } finally {
    db.close();
  }

  await expect(service.reserve(device, tokens)).rejects.toThrow();

  expect(upstream.logout).toHaveBeenCalledWith(await upstream.rotate.mock.results[0]?.value);
  expect(upstream.rpc).not.toHaveBeenCalled();
});
