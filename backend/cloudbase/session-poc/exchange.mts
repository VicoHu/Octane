import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

type Start = { state: string; challenge: string; deviceId: string; redirectUri: string };
type Redeem = Omit<Start, 'challenge'> & { code: string; verifier: string };

function isNonce(value: string) {
  return typeof value === 'string' && value.length === 43 &&
    Buffer.from(value, 'base64url').toString('base64url') === value;
}

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function createExchange(origin: string, redirectUri: string, now = Date.now) {
  const id = /^chrome-extension:\/\/([a-p]{32})$/.exec(origin)?.[1];
  if (!id || redirectUri !== `https://${id}.chromiumapp.org/octane`) {
    throw new Error('扩展登记无效');
  }
  type Transaction = Omit<Start, 'redirectUri'> & { expiresAt: number };
  const pending = new Map<string, Transaction>();
  const issued = new Map<string, Transaction & { sessionId: string }>();

  function sweep() {
    const time = now();
    for (const entries of [pending, issued]) {
      for (const [key, value] of entries) {
        if (value.expiresAt <= time) entries.delete(key);
      }
    }
    return time;
  }

  return {
    start(caller: string, input: Start) {
      if (caller !== origin || input?.redirectUri !== redirectUri) throw new Error('登录交易无效');
      const { state, challenge, deviceId } = input;
      if (!isNonce(state) || !isNonce(challenge) || typeof deviceId !== 'string' || !uuid.test(deviceId)) {
        throw new Error('登录交易无效');
      }
      const tx = randomBytes(32).toString('base64url');
      pending.set(tx, { state, challenge, deviceId, expiresAt: sweep() + 120_000 });
      return tx;
    },

    bind(tx: string, sessionId: string) {
      const time = sweep();
      const transaction = pending.get(tx);
      pending.delete(tx);
      if (!transaction || typeof sessionId !== 'string' || !sessionId.trim()) throw new Error('登录交易无效');
      const code = randomBytes(32).toString('base64url');
      issued.set(code, { ...transaction, sessionId, expiresAt: Math.min(time + 30_000, transaction.expiresAt) });
      return { code, state: transaction.state, redirectUri };
    },

    consume(caller: string, input: Redeem) {
      sweep();
      // 单进程内先取出并销毁，任何一次兑换尝试都会令短码失效。
      const code = input?.code;
      const grant = issued.get(code);
      issued.delete(code);
      if (!grant || caller !== origin || input.redirectUri !== redirectUri ||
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
