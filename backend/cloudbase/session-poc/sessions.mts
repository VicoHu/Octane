export type Tokens = { access: string; refresh: string; sdkDevice: string };
export type Action = 'write' | 'read' | 'revoke';
export type SessionApi = {
  check(tokens: Tokens): Promise<string>;
  enroll(tokens: Tokens, device: string, proof: string): Promise<number>;
  rotate(tokens: Tokens): Promise<Tokens>;
  logout(tokens: Tokens): Promise<void>;
  rpc(tokens: Tokens, device: string, proof: string, action: Action, value: string | null): Promise<unknown>;
};

export class MissingSession extends Error {}

export function createSessions(api: SessionApi) {
  const sessions = new Map<string, {
    device: string; owner: string; tokens: Tokens; active: boolean; confirmed: boolean; proof: string;
    expiresAt: number;
    enrolling?: Promise<number>;
    refreshing?: Promise<void>;
    previous?: string;
    lastRefresh?: string;
  }>();
  const activeOn = (device: string) => Array.from(sessions.entries()).find(([id, row]) => row.device === device && current(id)?.active);
  const activating = new Set<string>();
  function current(id: string) {
    const row = sessions.get(id);
    if (!row || row.expiresAt > Date.now()) return row;
    sessions.delete(id);
    void api.logout(row.tokens).catch(() => {});
    return undefined;
  }
  const random = () => Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64url');
  return {
    async reserve(device: string, tokens: Tokens) {
      const previous = activeOn(device)?.[0];
      const owner = await api.check(tokens);
      const next = await api.rotate(tokens);
      if (!owner || await api.check(next) !== owner) throw new Error('身份不一致');
      const id = random();
      sessions.set(id, { device, owner, tokens: next, active: false, confirmed: false, proof: random(), previous, expiresAt: Date.now() + 30_000 });
      setTimeout(current, 30_000, id).unref?.();
      return id;
    },
    async activate(id: string, device: string) {
      const row = current(id);
      if (!row || row.device !== device) throw new MissingSession('未找到预留会话');
      if (row.active) return { ok: true };
      if (activating.has(device)) throw new Error('设备登记中');
      const prior = activeOn(device);
      if (row.previous !== prior?.[0] || (prior && row.owner !== prior[1].owner)) {
        sessions.delete(id);
        void api.logout(row.tokens).catch(() => {});
        throw new Error('设备已登录');
      }
      activating.add(device);
      try {
        if (await api.check(row.tokens) !== row.owner || !current(id) || row.previous !== activeOn(device)?.[0]) {
          throw new Error('身份不一致');
        }
        // 从发起登记前起算，不能把网络等待时间计入设备有效期。
        const limit = Date.now() + 30 * 60_000;
        row.enrolling = api.enroll(row.tokens, device, row.proof);
        const expiresAt = Math.min(limit, await row.enrolling);
        if (!current(id)) throw new MissingSession('预留已过期');
        row.expiresAt = expiresAt;
        if (!current(id)) throw new MissingSession('登记已过期');
        row.active = true;
        setTimeout(current, expiresAt - Date.now(), id).unref?.();
        if (prior) {
          sessions.delete(prior[0]);
          await prior[1].refreshing?.catch(() => {});
          await api.logout(prior[1].tokens).catch(() => {});
          if (!current(id)) throw new MissingSession('登记已失效');
        }
        return { ok: true };
      } finally {
        activating.delete(device);
      }
    },
    async run(id: string, device: string, action: Action | 'confirm' | 'refresh', requestId?: string) {
      const row = current(id);
      if (!row || row.device !== device || (!row.active && action !== 'revoke')) throw new MissingSession('未授权');
      if (action === 'revoke') {
        sessions.delete(id);
        const enrollment = row.enrolling;
        try {
          // 登记超时也可能已经提交，持同一证明核实撤销结果。
          await enrollment?.catch(() => {});
          await row.refreshing;
          if (await api.check(row.tokens) !== row.owner) throw new Error('身份不一致');
          if (row.active || enrollment) await api.rpc(row.tokens, device, row.proof, 'revoke', null);
        } finally {
          await api.logout(row.tokens);
        }
        return { ok: true };
      }
      if (action === 'refresh') {
        row.refreshing ??= api.check(row.tokens).then(async owner => {
          if (owner !== row.owner) throw new Error('身份不一致');
          if (!current(id) || (requestId && requestId === row.lastRefresh)) return;
          const next = await api.rotate(row.tokens);
          if (await api.check(next) !== row.owner) throw new Error('身份不一致');
          row.tokens = next;
          row.lastRefresh = requestId;
        }).catch(() => {
          sessions.delete(id);
          throw new Error('重新登录');
        }).finally(() => { row.refreshing = undefined; });
        await row.refreshing;
        if (!current(id)) throw new MissingSession('已撤销');
        return { ok: true };
      }
      if (await api.check(row.tokens) !== row.owner) throw new Error('身份不一致');
      if (!current(id)) throw new MissingSession('已撤销');
      if (action === 'confirm') {
        row.confirmed = true;
        return { ok: true };
      }
      if (!row.confirmed || (action !== 'read' && action !== 'write')) throw new Error('未授权');
      const result = await api.rpc(row.tokens, device, row.proof, action, action === 'write' ? 'https://example.invalid/octane-p0' : null);
      if (!current(id)) throw new MissingSession('已撤销');
      return result;
    },
  };
}
