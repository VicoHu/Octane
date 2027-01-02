// @vitest-environment node
import { randomBytes } from 'node:crypto';
import { mkdtempDisposableSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, onTestFinished } from 'vitest';
import { StateStore } from '../../bff/store.mts';
import { createExchange } from '../exchange.mts';

const origin = 'chrome-extension://abcdefghijklmnopabcdefghijklmnop';
const redirectUri = 'https://abcdefghijklmnopabcdefghijklmnop.chromiumapp.org/octane';
const deviceId = 'c88da9a8-815f-4234-9bdf-3867df237535';
const verifier = 'AQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQE';
const challenge = 'VtX6czP210fbQsI5QH5dpMMvTHnzXQkrE0_TWkAtnFw';
const state = 'A'.repeat(43);
const request = { state, challenge, deviceId, redirectUri };

function bind(exchange: ReturnType<typeof createExchange>, tx: string, id: string) {
  exchange.prepare(tx, '首方随机值');
  return exchange.claim(tx, '首方随机值').issue(id);
}

describe('扩展登录交接 — 一次性交易', () => {
  it('交接中途切换服务实例 → 首方 Cookie 和回调短码分别只能消费一次', () => {
    const dir = mkdtempDisposableSync(join(tmpdir(), 'octane-login-'));
    const key = randomBytes(32);
    const stores = [1, 2].map(() => new StateStore(join(dir.path, 'db'), key, origin));
    onTestFinished(() => {
      stores.forEach(s => s.close());
      dir.remove();
    });
    const first = createExchange(origin, redirectUri, Date.now, stores[0]);
    const second = createExchange(origin, redirectUri, Date.now, stores[1]);
    const tx = first.start(origin, request);

    second.prepare(tx, '首方随机值');
    expect(() => second.claim(tx, '其他值')).toThrow();
    const ticket = first.claim(tx, '首方随机值');
    expect(ticket.device).toBe(deviceId);
    expect(() => second.claim(tx, '首方随机值')).toThrow();
    const callback = ticket.issue('预留会话');
    expect(() => ticket.issue('重复交接')).toThrow();
    const redeem = { ...callback, deviceId, verifier };
    expect(second.consume(origin, redeem)).toBe('预留会话');
    expect(() => first.consume(origin, redeem)).toThrow();
  });

  it('完成可信登录 → 回调仅含短码、状态和登记地址，原设备可兑换预留会话', () => {
    const exchange = createExchange(origin, redirectUri);
    const tx = exchange.start(origin, request);

    const callback = bind(exchange, tx, '预留会话');

    expect(tx).toMatch(/^[\w-]{43}$/);
    expect(callback).toEqual({ code: expect.stringMatching(/^[\w-]{43}$/), state, redirectUri });
    expect(callback.code).not.toBe(tx);
    expect(exchange.consume(origin, { ...callback, verifier, deviceId })).toBe('预留会话');
  });

  it('预设来源或回调并非同一扩展的固定地址 → 拒绝建立服务', () => {
    expect(() => createExchange('*', redirectUri)).toThrow('扩展登记无效');
    expect(() => createExchange(origin, redirectUri + '/')).toThrow('扩展登记无效');
    expect(() => createExchange(origin, redirectUri.replace('abc', 'aaa'))).toThrow('扩展登记无效');
  });

  it('其他扩展、缺失来源或改写回调 → 无法发起交易', () => {
    const exchange = createExchange(origin, redirectUri);

    expect(() => exchange.start('', request)).toThrow('登录交易无效');
    expect(() => exchange.start(origin.replace('abc', 'aaa'), request)).toThrow('登录交易无效');
    expect(() => exchange.start(origin, { ...request, redirectUri: redirectUri + '?next' })).toThrow('登录交易无效');
  });

  it('状态或挑战格式无效、缺少有效设备 → 无法发起交易', () => {
    const exchange = createExchange(origin, redirectUri);

    for (const invalid of [{ state: '短' }, { challenge: 'B'.repeat(43) }, { deviceId: '未知设备' }]) {
      expect(() => exchange.start(origin, { ...request, ...invalid })).toThrow('登录交易无效');
    }
  });

  it('未知交易、重复绑定或空会话 → 不签发授权码', () => {
    const exchange = createExchange(origin, redirectUri);
    const tx = exchange.start(origin, request);

    bind(exchange, tx, '原会话');

    expect(() => bind(exchange, tx, '新会话')).toThrow('登录交易无效');
    expect(() => bind(exchange, '无效交易', '新会话')).toThrow('登录交易无效');
    expect(() => bind(exchange, exchange.start(origin, request), ' ')).toThrow('登录交易无效');
  });

  it('两次同时兑换同一码 → 仅一次获得会话，之后不可重放', async () => {
    const exchange = createExchange(origin, redirectUri);
    const callback = bind(exchange, exchange.start(origin, request), '预留会话');
    const consume = () => exchange.consume(origin, { ...callback, verifier, deviceId });

    const results = await Promise.allSettled([Promise.resolve().then(consume), Promise.resolve().then(consume)]);

    expect(results.filter(item => item.status === 'fulfilled')).toEqual([{ status: 'fulfilled', value: '预留会话' }]);
    expect(consume).toThrow('授权码无效');
  });

  it('兑换时篡改来源、回调、设备或状态 → 拒绝且该码作废', () => {
    const exchange = createExchange(origin, redirectUri);
    const variants = [
      { caller: origin.replace('abc', 'aaa') },
      { redirectUri: redirectUri + '/' },
      { deviceId: deviceId.replace('c88', 'c99') },
      { state: verifier },
    ];

    for (const { caller = origin, ...tampered } of variants) {
      const callback = bind(exchange, exchange.start(origin, request), '预留会话');
      const valid = { ...callback, verifier, deviceId };

      expect(() => exchange.consume(caller, { ...valid, ...tampered })).toThrow('授权码无效');
      expect(() => exchange.consume(origin, valid)).toThrow('授权码无效');
    }
  });

  it('错误验证串、原样使用挑战或无效验证串 → 无法兑换或重试', () => {
    const exchange = createExchange(origin, redirectUri);

    for (const wrong of [state, challenge, '无效']) {
      const callback = bind(exchange, exchange.start(origin, request), '预留会话');

      expect(() => exchange.consume(origin, { ...callback, deviceId, verifier: wrong })).toThrow('授权码无效');
      expect(() => exchange.consume(origin, { ...callback, deviceId, verifier })).toThrow('授权码无效');
    }
  });

  it('登录耗时达到 120 秒 → 未完成的交易无法绑定', () => {
    let time = 0;
    const exchange = createExchange(origin, redirectUri, () => time);
    const tx = exchange.start(origin, request);

    time = 120_000;

    expect(() => bind(exchange, tx, '预留会话')).toThrow('登录交易无效');
  });

  it('已出码满 30 秒或达到原交易期限 → 过期，最后一毫秒仍可正常兑换', () => {
    for (const [issuedAt, deadline] of [[5_000, 35_000], [119_000, 120_000]] as const) {
      let time = 0;
      const exchange = createExchange(origin, redirectUri, () => time);
      const tx = exchange.start(origin, request);
      const other = exchange.start(origin, request);
      time = issuedAt;
      const first = bind(exchange, tx, '会话一');
      const second = bind(exchange, other, '会话二');

      time = deadline - 1;
      expect(exchange.consume(origin, { ...first, deviceId, verifier })).toBe('会话一');

      time = deadline;
      expect(() => exchange.consume(origin, { ...second, deviceId, verifier })).toThrow('授权码无效');
    }
  });
});
