import { describe, expect, it, vi } from 'vitest';
import { createSessions, MissingSession, type SessionApi } from '../sessions.mts';

const device = 'b17c7d31-02d6-49f7-b462-688b6aec72a7';
const otherDevice = '349ff6a5-a983-4068-b546-0c8e70b7e3cb';
const tokens = { access: '访问凭据', refresh: '刷新凭据', sdkDevice: '网页设备' };

function setup() {
  const api = {
    check: vi.fn<SessionApi['check']>().mockResolvedValue('合成甲'),
    enroll: vi.fn<SessionApi['enroll']>().mockResolvedValue(Date.now() + 2 * 60 * 60_000),
    rotate: vi.fn<SessionApi['rotate']>().mockResolvedValue({ ...tokens, access: '新访问', refresh: '新刷新' }),
    logout: vi.fn<SessionApi['logout']>().mockResolvedValue(undefined),
    rpc: vi.fn<SessionApi['rpc']>().mockResolvedValue({ ok: true }),
  };
  return { api, service: createSessions(api) };
}

async function confirmed() {
  const { api, service } = setup();
  const id = await service.reserve(device, tokens);
  await service.activate(id, device);
  await service.run(id, device, 'confirm');
  return { api, service, id };
}

describe('隔离合成通道 — 用户会话与设备撤销', () => {
  it('在线身份不成立 → 不建立会话或刷新上游凭据', async () => {
    const { api, service } = setup();
    api.check.mockRejectedValueOnce(new Error('在线检查失败'));

    await expect(service.reserve(device, tokens)).rejects.toThrow('在线检查失败');
    expect(api.rotate).not.toHaveBeenCalled();
  });

  it('交接刷新切换了主体 → 不能签发设备会话', async () => {
    const { api, service } = setup();
    api.check.mockResolvedValueOnce('合成甲').mockResolvedValueOnce('合成乙');

    await expect(service.reserve(device, tokens)).rejects.toThrow('身份不一致');
  });

  it('登录只预留不透明会话 → 未消费或未确认均不调用业务 RPC', async () => {
    const { api, service } = setup();
    const id = await service.reserve(device, tokens);

    expect(id).toMatch(/^[A-Za-z0-9_-]{43}$/);
    await expect(service.run(id, device, 'confirm')).rejects.toThrow();
    await service.activate(id, device);
    await expect(service.run(id, device, 'read')).rejects.toThrow();
    await expect(service.run(id, device, 'write')).rejects.toThrow();
    expect(api.rpc).not.toHaveBeenCalled();
  });

  it('其他设备提交确认 → 设备会话仍未获授权', async () => {
    const { api, service } = setup();
    const id = await service.reserve(device, tokens);
    await service.activate(id, device);

    await expect(service.run(id, otherDevice, 'confirm')).rejects.toThrow();
    await expect(service.run(id, device, 'read')).rejects.toThrow();
    expect(api.rpc).not.toHaveBeenCalled();
  });

  it('本人确认后 → 使用设备专属证明和轮换后的凭据写入单条合成书签', async () => {
    const { api, service, id } = await confirmed();
    expect(api.rpc).not.toHaveBeenCalled();
    await service.run(id, device, 'write');

    expect(api.rpc).toHaveBeenCalledWith(expect.objectContaining({ access: '新访问' }),
      device, expect.stringMatching(/^[A-Za-z0-9_-]{43}$/), 'write', 'https://example.invalid/octane-p0');
  });

  it('在线检查不可用 → 已确认的设备也不能读写', async () => {
    const { api, service, id } = await confirmed();

    api.check.mockRejectedValue(new Error('离线'));
    await expect(service.run(id, device, 'read')).rejects.toThrow();
    await expect(service.run(id, device, 'write')).rejects.toThrow();
    expect(api.rpc).not.toHaveBeenCalled();
  });

  it('主动刷新 → 下一次读使用轮换后重新验证的凭据', async () => {
    const { api, service, id } = await confirmed();
    api.rotate.mockResolvedValueOnce({ ...tokens, access: '第二代' });

    await service.run(id, device, 'refresh');
    await service.run(id, device, 'read');

    expect(api.rpc.mock.calls[0]?.[0].access).toBe('第二代');
  });

  it('撤销时先拒绝本设备重放，再销毁数据库绑定和上游会话', async () => {
    const { api, service, id } = await confirmed();

    const done = service.run(id, device, 'revoke');
    await expect(service.run(id, device, 'read')).rejects.toThrow();
    await done;

    expect(api.rpc.mock.calls.map(args => args[3])).toEqual(['revoke']);
    expect(api.logout).toHaveBeenCalledTimes(1);
    await expect(service.run(id, device, 'refresh')).rejects.toThrow();
  });

  it('退出时旧写入仍在验证身份 → 不再提交写入', async () => {
    const { api, service, id } = await confirmed();

    const [write, exit] = await Promise.allSettled([
      service.run(id, device, 'write'), service.run(id, device, 'revoke'),
    ]);

    expect(write.status).toBe('rejected');
    expect(exit.status).toBe('fulfilled');
    expect(api.rpc.mock.calls.map(args => args[3])).toEqual(['revoke']);
  });

  it('两端入口同时请求同一设备刷新 → 只轮换一次，失败即停用', async () => {
    const { api, service } = setup();
    const id = await service.reserve(device, tokens);
    await service.activate(id, device);
    api.rotate.mockRejectedValue(new Error('刷新结果未知'));

    const result = await Promise.allSettled([
      service.run(id, device, 'refresh'), service.run(id, device, 'refresh'),
    ]);

    expect(result.map(x => x.status)).toEqual(['rejected', 'rejected']);
    expect(api.rotate).toHaveBeenCalledTimes(2);
    await expect(service.run(id, device, 'confirm')).rejects.toThrow();
  });

  it('预留未兑换超过短码时限 → 清除会话并退出上游', async () => {
    vi.useFakeTimers();
    try {
      const { api, service } = setup();
      const id = await service.reserve(device, tokens);

      await vi.advanceTimersByTimeAsync(30_000);

      await expect(service.activate(id, device)).rejects.toThrow();
      expect(api.logout).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('登记证明只交给用户态适配器 → 激活响应不向客户端透露证明', async () => {
    const { api, service } = setup();
    const id = await service.reserve(device, tokens);
    const binding = await service.activate(id, device);
    await service.run(id, device, 'confirm');
    await service.run(id, device, 'read');

    const proof = api.rpc.mock.calls[0]![2];
    expect(api.enroll.mock.calls[0]?.[2]).toBe(proof);
    expect(binding).toEqual({ ok: true });
  });

  it('同时预留两笔交易 → 旧快照不能覆盖已激活设备', async () => {
    const { service } = setup();
    const old = await service.reserve(device, tokens);
    const next = await service.reserve(device, tokens);
    await service.activate(old, device);
    await expect(service.activate(next, device)).rejects.toThrow('设备已登录');

    await service.run(old, device, 'revoke');
    const fresh = await service.reserve(device, tokens);
    await expect(service.activate(fresh, device)).resolves.toEqual({ ok: true });
    await expect(service.run(old, device, 'confirm')).rejects.toThrow();
  });

  it('两个刷新请求的身份核验耗时不同 → 共享核验和轮换', async () => {
    const { api, service } = setup();
    const id = await service.reserve(device, tokens);
    await service.activate(id, device);
    api.check.mockResolvedValueOnce('合成甲').mockImplementationOnce(async () => {
      await new Promise<void>(resolve => setImmediate(resolve));
      return '合成甲';
    });
    api.rotate.mockClear();

    await Promise.all([service.run(id, device, 'refresh'), service.run(id, device, 'refresh')]);

    expect(api.rotate).toHaveBeenCalledTimes(1);
  });

  it('退出时已提交的读取延迟返回 → 不向已撤销设备交付结果', async () => {
    const { api, service, id } = await confirmed();
    const sent = Promise.withResolvers<void>();
    const reply = Promise.withResolvers<unknown>();
    api.rpc.mockImplementationOnce(() => {
      sent.resolve();
      return reply.promise;
    });
    const read = service.run(id, device, 'read');
    await sent.promise;
    await service.run(id, device, 'revoke');
    reply.resolve({ value: 'https://example.invalid/octane-p0' });

    await expect(read).rejects.toThrow('已撤销');
  });

  it.each(['check', 'rpc', 'logout'] as const)('退出时 %s 失败 → 报告失败且本机服务不再接受旧会话', async step => {
    const { api, service, id } = await confirmed();
    api[step].mockRejectedValueOnce(new Error('未能完成远程退出'));

    await expect(service.run(id, device, 'revoke')).rejects.toThrow('未能完成远程退出');

    expect(api.logout).toHaveBeenCalledTimes(1);
    expect(api.rpc.mock.calls.map(args => args[3])).toEqual(step === 'check' ? [] : ['revoke']);
    await expect(service.run(id, device, 'read')).rejects.toThrow('未授权');
    await expect(service.run(id, device, 'write')).rejects.toThrow('未授权');
  });

  it('持久化完成后才登记设备 → 激活响应丢失可安全再次确认', async () => {
    const { api, service } = setup();
    const id = await service.reserve(device, tokens);
    expect(api.enroll).not.toHaveBeenCalled();

    await service.activate(id, device);
    expect(api.enroll).toHaveBeenCalledTimes(1);
    await expect(service.activate(id, device)).resolves.toEqual({ ok: true });
    expect(api.enroll).toHaveBeenCalledTimes(1);
    expect(api.rpc).not.toHaveBeenCalled();
  });

  it('刷新应答中断后同一用户重新登录 → 新证明替换旧会话，必须重新确认', async () => {
    const { service, api, id } = await confirmed();
    await service.run(id, device, 'refresh');

    const next = await service.reserve(device, tokens);
    await service.activate(next, device);

    await expect(service.run(id, device, 'read')).rejects.toThrow('未授权');
    await expect(service.run(next, device, 'read')).rejects.toThrow('未授权');
    expect(api.enroll.mock.calls[0]?.[2]).not.toBe(api.enroll.mock.calls[1]?.[2]);
    expect(api.logout).toHaveBeenCalledTimes(1);
    await service.run(next, device, 'confirm');
    await expect(service.run(next, device, 'read')).resolves.toEqual({ ok: true });
  });

  it('同一刷新请求被浏览器再次送达 → 重验在线身份且不再次轮换', async () => {
    const { api, service, id } = await confirmed();
    api.rotate.mockClear();
    const request = crypto.randomUUID();
    await service.run(id, device, 'refresh', request);
    await service.run(id, device, 'refresh', request);

    expect(api.rotate).toHaveBeenCalledTimes(1);
    api.check.mockRejectedValueOnce(new Error('离线'));
    await expect(service.run(id, device, 'refresh', request)).rejects.toThrow();
  });

  it('已落盘但未激活时退出 → 丢弃预留并只退出上游', async () => {
    const { api, service } = setup();
    const id = await service.reserve(device, tokens);

    await expect(service.run(id, device, 'revoke')).resolves.toEqual({ ok: true });

    expect(api.logout).toHaveBeenCalledTimes(1);
    expect(api.rpc).not.toHaveBeenCalled();
    await expect(service.activate(id, device)).rejects.toThrow('未找到预留会话');
  });

  it('退出时设备仍在登记 → 等待登记结果并撤销，不恢复会话', async () => {
    const { api, service } = setup();
    const id = await service.reserve(device, tokens);
    const started = Promise.withResolvers<void>();
    const finish = Promise.withResolvers<number>();
    api.enroll.mockImplementationOnce(() => {
      started.resolve();
      return finish.promise;
    });
    const activation = service.activate(id, device);
    await started.promise;

    const revoke = service.run(id, device, 'revoke');
    finish.resolve(Date.now() + 60_000);

    await expect(activation).rejects.toThrow();
    await expect(revoke).resolves.toEqual({ ok: true });
    expect(api.rpc.mock.calls.map(args => args[3])).toEqual(['revoke']);
  });

  it('设备证明到期 → 本机会话也必须失效并要求重新登录', async () => {
    vi.useFakeTimers();
    try {
      const { service, api, id } = await confirmed();

      await vi.advanceTimersByTimeAsync(30 * 60_000);

      await expect(service.run(id, device, 'read')).rejects.toThrow('未授权');
      expect(api.logout).toHaveBeenCalledTimes(1);
      expect(api.rpc).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it('登记已提交但应答未知 → 退出仍须核实数据库撤销结果', async () => {
    const { service, api } = setup();
    const id = await service.reserve(device, tokens);
    api.enroll.mockRejectedValueOnce(new Error('登记响应丢失'));
    await expect(service.activate(id, device)).rejects.toThrow('登记响应丢失');
    api.rpc.mockRejectedValueOnce(new Error('撤销未确认'));

    await expect(service.run(id, device, 'revoke')).rejects.toThrow('撤销未确认');

    expect(api.rpc.mock.calls.map(args => args[3])).toEqual(['revoke']);
    expect(api.logout).toHaveBeenCalledTimes(1);
  });

  it('设备预置资格早于半小时到期 → 立即要求重登，不再确认或刷新', async () => {
    vi.useFakeTimers();
    try {
      const { api, service } = setup();
      const id = await service.reserve(device, tokens);
      api.enroll.mockResolvedValueOnce(Date.now() + 10_000);
      await service.activate(id, device);
      api.rotate.mockClear();

      vi.setSystemTime(Date.now() + 10_000);

      await expect(service.run(id, device, 'confirm')).rejects.toBeInstanceOf(MissingSession);
      await expect(service.run(id, device, 'refresh')).rejects.toBeInstanceOf(MissingSession);
      expect(api.rotate).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it('刷新核验期间设备资格到期 → 不向上游发送轮换请求', async () => {
    vi.useFakeTimers();
    try {
      const { service, api, id } = await confirmed();
      api.rotate.mockClear();
      api.check.mockImplementationOnce(async () => {
        vi.setSystemTime(Date.now() + 30 * 60_000);
        return '合成甲';
      });

      await expect(service.run(id, device, 'refresh')).rejects.toBeInstanceOf(MissingSession);
      expect(api.rotate).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it('重登时清理前一会话耗尽新资格 → 激活不能报告成功', async () => {
    vi.useFakeTimers();
    try {
      const { service, api } = await confirmed();
      const fresh = await service.reserve(device, tokens);
      const deadline = Date.now() + 1000;
      api.enroll.mockResolvedValueOnce(deadline);
      api.logout.mockImplementationOnce(async () => { vi.setSystemTime(deadline); });

      await expect(service.activate(fresh, device)).rejects.toBeInstanceOf(MissingSession);
      await expect(service.run(fresh, device, 'confirm')).rejects.toBeInstanceOf(MissingSession);
    } finally {
      vi.useRealTimers();
    }
  });
});
