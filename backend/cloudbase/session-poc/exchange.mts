import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import type { StateStore } from '../bff/store.mts';

type Start = { state: string; challenge: string; deviceId: string; redirectUri: string };
type Redeem = Omit<Start, 'challenge'> & { code: string; verifier: string };

export function isNonce(value: string) {
  return typeof value === 'string' && value.length === 43 &&
    Buffer.from(value, 'base64url').toString('base64url') === value;
}

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function createExchange(origin: string, redirectUri: string, now = Date.now, store?: StateStore) {
  const id = /^chrome-extension:\/\/([a-p]{32})$/.exec(origin)?.[1];
  if (!id || redirectUri !== `https://${id}.chromiumapp.org/octane`) {
    throw new Error('扩展登记无效');
  }
  type Transaction = Omit<Start, 'redirectUri'> & { expiresAt: number };
  type Ticket = Transaction & { sessionId?: string };
  // 仅原 v2 实验没有持久存储。
  const memory = new Map<string, Ticket>();
  function put(key: string, value: Ticket) {
    if (store) {
      if (!store.create(key, value, value.expiresAt)) throw new Error('登录交易无效');
    } else {
      for (const [k, entry] of memory) if (entry.expiresAt <= now()) memory.delete(k);
      memory.set(key, value);
    }
  }
  function take(key: string) {
    if (store) {
      const entry = store.get<Ticket>(key);
      return entry && store.take<Ticket>(key, entry.version);
    }
    const ticket = memory.get(key);
    memory.delete(key);
    return ticket && ticket.expiresAt > now() ? ticket : undefined;
  }
  function issue(transaction: Ticket, sessionId: string) {
    const time = now();
    if (transaction.expiresAt <= time || typeof sessionId !== 'string' || !sessionId.trim()) {
      throw new Error('登录交易无效');
    }
    const code = randomBytes(32).toString('base64url');
    put('code:' + code, { ...transaction, sessionId, expiresAt: Math.min(time + 30_000, transaction.expiresAt) });
    return { code, state: transaction.state, redirectUri };
  }

  return {
    start(caller: string, input: Start) {
      if (caller !== origin || input?.redirectUri !== redirectUri) throw new Error('登录交易无效');
      const { state, challenge, deviceId } = input;
      if (!isNonce(state) || !isNonce(challenge) || typeof deviceId !== 'string' || !uuid.test(deviceId)) {
        throw new Error('登录交易无效');
      }
      const tx = randomBytes(32).toString('base64url');
      put('tx:' + tx, { state, challenge, deviceId, expiresAt: now() + 120_000 });
      return tx;
    },

    prepare(tx: string, cookie: string) {
      const transaction = take('tx:' + tx);
      if (!transaction) throw new Error('登录交易无效');
      put(JSON.stringify(['cookie', tx, cookie]), transaction);
    },

    claim(tx: string, cookie: string) {
      const transaction = take(JSON.stringify(['cookie', tx, cookie]));
      if (!transaction) throw new Error('登录交易无效');
      let used = false;
      return {
        device: transaction.deviceId,
        issue(session: string) {
          if (used) throw new Error('登录交易无效');
          used = true;
          return issue(transaction, session);
        },
      };
    },

    consume(caller: string, input: Redeem) {
      // 先原子消费，再校验。失败也不允许重复尝试同一短码。
      const grant = take('code:' + input?.code);
      if (!grant?.sessionId || caller !== origin || input.redirectUri !== redirectUri ||
          input.state !== grant.state || input.deviceId !== grant.deviceId) {
        throw new Error('授权码无效');
      }
      if (!isNonce(input.verifier)) throw new Error('授权码无效');
      const digest = createHash('sha256').update(input.verifier).digest();
      if (!timingSafeEqual(digest, Buffer.from(grant.challenge, 'base64url'))) {
        throw new Error('授权码无效');
      }
      return grant.sessionId;
    },
  };
}
