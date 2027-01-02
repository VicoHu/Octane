import { randomBytes } from 'node:crypto';
import { createServer, type ServerOptions } from 'node:https';
import { readFileSync } from 'node:fs';
import { createExchange } from './exchange.mts';
import type { StateStore } from '../bff/store.mts';
import { SessionBusy, type devices } from '../bff/devices.mts';
import { createSessions, MissingSession, type SessionApi } from './sessions.mts';

const home = 'https://localhost:8080';
const actions = ['read', 'write', 'refresh', 'confirm', 'revoke'] as const;

// 仅运行在本机回环接口。服务端没有数据库管理权限。
export function trialServer(tls: ServerOptions, origin: string, gateway: string, script: string,
  api: SessionApi | { store: StateStore; sessions: ReturnType<typeof devices> }) {
  const redirect = 'https://' + origin.slice('chrome-extension://'.length) + '.chromiumapp.org/octane';
  const exchange = createExchange(origin, redirect, Date.now, 'store' in api ? api.store : undefined);
  const sessions = 'sessions' in api ? api.sessions : createSessions(api);
  const page = readFileSync(new URL('./login.html', import.meta.url));

  return createServer(tls, async (req, res) => {
    res.setHeader('cache-control', 'no-store');
    res.setHeader('referrer-policy', 'no-referrer');
    res.setHeader('x-content-type-options', 'nosniff');
    res.setHeader('content-security-policy',
      `default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'; script-src 'self'; connect-src 'self' ${gateway}`);
    try {
      if (req.headers.host !== 'localhost:8080') throw new Error();
      if (req.method === 'GET' && req.url === '/login') {
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(page);
        return;
      }
      if (req.method === 'GET' && req.url === '/login.js') {
        res.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8' }).end(script);
        return;
      }
      const caller = req.headers.origin;
      const login = req.url === '/prepare' || req.url === '/bind';
      if (req.method !== 'POST' || caller !== (login ? home : origin)
        || req.headers['content-type'] !== 'application/json') throw new Error();
      const size = Number(req.headers['content-length']);
      if (!Number.isInteger(size) || size < 2 || size > (login ? 16384 : 1024)) throw new Error();
      let body = '';
      for await (const chunk of req.setEncoding('utf8')) body += chunk;
      const data = JSON.parse(body);
      const fields = (...keys: string[]) => {
        if (!data || Object.keys(data).length !== keys.length ||
          keys.some(k => typeof data[k] !== 'string' || !data[k])) throw new Error();
      };
      const reply = (value: unknown) => res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(value));
      if (req.url === '/start') {
        fields('state', 'challenge', 'deviceId', 'redirectUri');
        const tx = exchange.start(caller, data);
        reply({ tx });
      } else if (req.url === '/prepare') {
        fields('tx');
        const cookie = '__Host-octane=' + randomBytes(32).toString('base64url');
        exchange.prepare(data.tx, cookie);
        res.setHeader('set-cookie', cookie + '; Secure; HttpOnly; SameSite=Strict; Path=/; Max-Age=120');
        reply({ ok: true });
      } else if (req.url === '/bind') {
        fields('tx', 'access', 'refresh', 'sdkDevice');
        const tx = exchange.claim(data.tx, req.headers.cookie ?? '');
        res.setHeader('set-cookie', '__Host-octane=; Secure; HttpOnly; SameSite=Strict; Path=/; Max-Age=0');
        const id = await sessions.reserve(tx.device, { access: data.access, refresh: data.refresh, sdkDevice: data.sdkDevice });
        reply(tx.issue(id));
      } else if (req.url === '/exchange') {
        fields('code', 'state', 'verifier', 'deviceId', 'redirectUri');
        const session = exchange.consume(caller, data);
        reply({ session });
      } else {
        const action = actions.find(a => '/' + a === req.url);
        const id = /^Bearer ([\w-]{43})$/.exec(req.headers.authorization ?? '')?.[1];
        if (!id) throw new Error();
        if (req.url === '/activate') {
          fields('deviceId');
          reply(await sessions.activate(id, data.deviceId));
          return;
        }
        if ('sessions' in api && (req.url === '/challenge' || req.url === '/verify')) {
          const verify = req.url === '/verify';
          if (verify) {
            fields('deviceId', 'code');
            if (!/^[0-9]{6}$/.test(data.code)) throw new Error();
          } else fields('deviceId');
          reply(await api.sessions.run(id, data.deviceId, verify ? 'verify' : 'challenge', data.code));
          return;
        }
        if (!action) throw new Error();
        if (action === 'write') {
          fields('deviceId', 'value');
          if (data.value !== 'https://example.invalid/octane-p0') throw new Error();
        } else if (action === 'refresh') {
          fields('deviceId', 'requestId');
          if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(data.requestId)) throw new Error();
        } else fields('deviceId');
        reply(await sessions.run(id, data.deviceId, action, data.requestId));
      }
    } catch (error) {
      res.writeHead(error instanceof MissingSession ? 401 : error instanceof SessionBusy ? 409 : 403).end();
    }
  });
}
