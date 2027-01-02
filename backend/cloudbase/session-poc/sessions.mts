import { createHash } from 'node:crypto';

export type Tokens = { access: string; refresh: string; sdkDevice: string };
export type Action = 'write' | 'read' | 'revoke';
export type SessionApi = {
  check(tokens: Tokens): Promise<string>;
  rotate(tokens: Tokens): Promise<Tokens>;
  logout(tokens: Tokens): Promise<void>;
  rpc(tokens: Tokens, device: string, proof: string, action: Action, value: string | null): Promise<unknown>;
};

export function createSessions(api: SessionApi) {
  const sessions = new Map<string, {
    device: string; owner: string; tokens: Tokens; active: boolean; confirmed: boolean; proof: string;
    refreshing?: Promise<void>;
  }>();
  const random = () => Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64url');
  return {
    async reserve(device: string, tokens: Tokens) {
      const owner = await api.check(tokens);
      const next = await api.rotate(tokens);
      if (!owner || await api.check(next) !== owner) throw new Error('身份不一致');
      const id = random();
      sessions.set(id, { device, owner, tokens: next, active: false, confirmed: false, proof: random() });
      setTimeout(() => {
        const row = sessions.get(id);
        if (row && !row.active) {
          sessions.delete(id);
          void api.logout(row.tokens).catch(() => {});
        }
      }, 30_000).unref?.();
      return id;
    },
    activate(id: string) {
      const row = sessions.get(id);
      if (!row || row.active) throw new Error('未找到预留会话');
      if (Array.from(sessions.values()).some(other => other.active && other.device === row.device)) {
        sessions.delete(id);
        void api.logout(row.tokens).catch(() => {});
        throw new Error('设备已登录');
      }
      row.active = true;
      return { device: row.device, owner: row.owner, digest: createHash('sha256').update(row.proof).digest('hex') };
    },
    async run(id: string, device: string, action: Action | 'confirm' | 'refresh') {
      const row = sessions.get(id);
      if (!row?.active || row.device !== device) throw new Error('未授权');
      if (action === 'revoke') {
        sessions.delete(id);
        try {
          await row.refreshing;
          if (await api.check(row.tokens) !== row.owner) throw new Error('身份不一致');
          await api.rpc(row.tokens, device, row.proof, 'revoke', null);
        } finally {
          await api.logout(row.tokens);
        }
        return { ok: true };
      }
      if (action === 'refresh') {
        row.refreshing ??= api.check(row.tokens).then(async owner => {
          if (owner !== row.owner) throw new Error('身份不一致');
          const next = await api.rotate(row.tokens);
          if (await api.check(next) !== row.owner) throw new Error('身份不一致');
          row.tokens = next;
        }).catch(() => {
          sessions.delete(id);
          throw new Error('重新登录');
        }).finally(() => { row.refreshing = undefined; });
        await row.refreshing;
        if (!sessions.has(id)) throw new Error('已撤销');
        return { ok: true };
      }
      if (await api.check(row.tokens) !== row.owner) throw new Error('身份不一致');
      if (!sessions.has(id)) throw new Error('已撤销');
      if (action === 'confirm') {
        row.confirmed = true;
        return { ok: true };
      }
      if (!row.confirmed || (action !== 'read' && action !== 'write')) throw new Error('未授权');
      const result = await api.rpc(row.tokens, device, row.proof, action, action === 'write' ? 'https://example.invalid/octane-p0' : null);
      if (!sessions.has(id)) throw new Error('已撤销');
      return result;
    },
  };
}
