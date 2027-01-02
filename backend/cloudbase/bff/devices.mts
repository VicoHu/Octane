import { randomBytes, randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { MissingSession, type Action, type Tokens } from '../session-poc/sessions.mts';
import type { StateStore } from './store.mts';
import type { syncGateway } from './gateway.mts';

type Gateway = Awaited<ReturnType<typeof syncGateway>>;
type Account = Awaited<ReturnType<Gateway['identity']>>;
type Session = {
  kind: 'device';
  id: string;
  device: string;
  account: Account;
  refreshing?: { request: string; until: number };
  lastRefresh?: string;
  tokens: Tokens;
  challenge?: { id: string; deadline: number };
  verified?: { binding: string; proof: string; stage: 'verified' | 'enrolling' | 'confirmed' };
};

const nonce = () => randomBytes(32).toString('base64url');
const lifetime = 30 * 60_000;

export class SessionBusy extends Error {}

export function devices(store: StateStore, api: Gateway) {
  async function online(row: Session, version?: number) {
    const current = await api.identity(row.tokens).catch(() => null);
    if (current?.sub !== row.account.sub || current.email !== row.account.email) {
      if (version !== undefined && !store.take('active:' + row.device, version)) throw new Error('请求已失效');
      throw new MissingSession('无法确认当前身份');
    }
  }

  async function refresh(key: string, id: string, request: string) {
    const deadline = performance.now() + 8_000;
    while (performance.now() < deadline) {
      const entry = store.get<Session>(key);
      if (!entry || entry.value.id !== id) throw new MissingSession('会话已失效');
      const { value: row, version, expiresAt } = entry;
      if (row.refreshing) {
        if (row.refreshing.until <= Date.now()) throw new MissingSession('轮换结果不明，请重新登录');
        if (row.refreshing.request !== request) throw new SessionBusy();
        await delay(50);
        continue;
      }
      if (row.lastRefresh === request) return { ok: true };

      // 先占用再访问上游。中断后不得复用结果未知的刷新凭据。
      const until = Date.now() + 60_000;
      row.refreshing = { request, until };
      if (!store.replace(key, version, row, expiresAt)) continue;
      try {
        await online(row, version + 1);
        if (until <= Date.now() || store.get(key)?.version !== version + 1) throw new MissingSession();
        row.tokens = await api.rotate(row.tokens);
        await online(row, version + 1);
        row.lastRefresh = request;
        delete row.refreshing;
        if (until <= Date.now() || !store.replace(key, version + 1, row, expiresAt)) throw new MissingSession();
        return { ok: true };
      } catch {
        // 轮换期间退出或未能写回时，清理已核对过身份的新会话。
        if (!row.refreshing) await api.logout(row.tokens).catch(() => {});
        store.take(key, version + 1);
        throw new MissingSession('请重新登录');
      }
    }
    throw new SessionBusy();
  }

  async function retire(row: Session) {
    await online(row);
    try {
      const grant = row.verified;
      if (grant && grant.stage !== 'verified') await api.rpc(row.tokens, grant.binding, grant.proof, 'revoke');
    } finally {
      await api.logout(row.tokens);
    }
  }

  return {
    async expire() {
      const rows = store.collectExpired().filter((value): value is Session =>
        !!value && typeof value === 'object' && 'kind' in value && value.kind === 'device');
      const results = await Promise.allSettled(rows.map(retire));
      return results.filter(result => result.status === 'rejected').length;
    },
    async reserve(device: string, tokens: Tokens) {
      const previous = store.get<Session>('active:' + device);
      const account = await api.identity(tokens);
      if (previous && previous.value.account.sub !== account.sub) throw new Error('请先退出原账号');
      const row = { kind: 'device' as const, id: nonce(), device, account, tokens: await api.rotate(tokens), previous: previous?.version };
      await online(row);
      try {
        if (!store.create('pending:' + row.id, row, Date.now() + 30_000)) throw new Error('预留失败');
        return row.id;
      } catch (error) {
        // 无持久记录，定时回收无法接管。
        await api.logout(row.tokens).catch(() => {});
        throw error;
      }
    },
    async activate(id: string, device: string) {
      const key = 'active:' + device;
      if (store.get<Session>(key)?.value.id === id) return { ok: true };
      const pending = store.get<Session & { previous?: number }>('pending:' + id);
      if (!pending || pending.value.device !== device) throw new MissingSession('预留已失效');
      await online(pending.value);
      const prior = store.get<Session>(key);
      if (prior?.version !== pending.value.previous ||
          !store.activate('pending:' + id, pending.version, key, prior?.version, Date.now() + lifetime)) {
        throw new MissingSession('请重新登录');
      }
      if (prior) {
        // 新会话未授权。旧会话已在本机失效，远程清理失败最多保留到原登记截止。
        await retire(prior.value).catch(() => {});
        if (store.get<Session>(key)?.value.id !== id) throw new MissingSession('会话已失效');
      }
      return { ok: true };
    },
    async run(id: string, device: string, action: Action | 'confirm' | 'refresh' | 'challenge' | 'verify', input?: string) {
      if (action === 'revoke') {
        const pending = store.get<Session>('pending:' + id);
        if (pending?.value.device === device && store.take('pending:' + id, pending.version)) {
          await retire(pending.value);
          return { ok: true };
        }
      }
      const key = 'active:' + device;
      if (action === 'refresh' && input) return refresh(key, id, input);
      const entry = store.get<Session>(key);
      if (!entry || entry.value.id !== id) throw new MissingSession('会话已失效');
      const { value: row, expiresAt } = entry;
      let version = entry.version;
      function stale(): never {
        if (store.get<Session>(key)?.value.id === id) throw new SessionBusy();
        throw new MissingSession('会话已失效');
      }
      function save() {
        if (!store.replace(key, version, row, expiresAt)) stale();
        version++;
      }
      function ensureCurrent() {
        if (store.get(key)?.version !== version) stale();
      }
      if (action === 'revoke') {
        // 先停用设备会话。上游结果不确定时不能恢复授权，也不报告远程成功。
        if (!store.take(key, version)) throw new MissingSession('会话已失效');
        await retire(row);
        if (row.refreshing) throw new Error('轮换未决，远程退出未确认');
        return { ok: true };
      }
      if (row.refreshing) {
        if (row.refreshing.until > Date.now()) throw new SessionBusy();
        throw new MissingSession('轮换结果不明，请重新登录');
      }
      await online(row, version);
      ensureCurrent();
      if (action === 'challenge' && !row.verified) {
        const start = Date.now();
        if (!store.create('cooldown:' + row.account.email, {}, start + 60_000)) throw new Error('请稍后再试');
        delete row.challenge;
        save();
        const { id: challenge, seconds } = await api.challenge(row.account);
        row.challenge = { id: challenge, deadline: start + seconds * 1000 };
        save();
        return { seconds };
      }
      if (action === 'verify' && input && row.challenge && row.challenge.deadline > Date.now()) {
        const challenge = row.challenge;
        delete row.challenge;
        save();
        await api.verify(challenge.id, input);
        await online(row, version);
        if (challenge.deadline <= Date.now()) throw new Error('验证码已过期');
        // 只记录当前用户、邮箱、设备会话下的核验结果，不保存验证码或上游验证令牌。
        row.verified = { binding: randomUUID(), proof: nonce(), stage: 'verified' };
        save();
        return { ok: true };
      }
      const grant = row.verified;
      if (!grant) throw new Error('尚未核验邮箱');
      const rpc = (op: Parameters<Gateway['rpc']>[3]) => api.rpc(row.tokens, grant.binding, grant.proof, op);
      if (action === 'confirm') {
        if (grant.stage !== 'confirmed') {
          grant.stage = 'enrolling';
          save();
          await rpc('enroll');
          ensureCurrent();
          await rpc('confirm');
          grant.stage = 'confirmed';
          save();
        }
        return { ok: true };
      }
      if ((action === 'read' || action === 'write') && grant.stage === 'confirmed') {
        const result = await rpc(action);
        ensureCurrent();
        return result;
      }
      throw new Error('未授权');
    },
  };
}
