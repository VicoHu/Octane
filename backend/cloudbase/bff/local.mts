import type { ServerOptions } from 'node:https';
import { trialServer } from '../session-poc/server.mts';
import { devices } from './devices.mts';
import { syncGateway } from './gateway.mts';
import { StateStore } from './store.mts';

const operations = ['/login', '/login.js', '/start', '/prepare', '/bind', '/exchange', '/activate',
  '/challenge', '/verify', '/confirm', '/read', '/write', '/refresh', '/revoke'];

type Config = {
  tls: ServerOptions;
  env: string;
  origin: string;
  script: string;
  statePath: string;
  storageKey: Uint8Array;
  registration: string;
  allowed?: { sub: string; email: string };
  audit(event: { operation: string; status: number; elapsedMs: number }): void;
};

// 本机入口仅监听 127.0.0.1:8080。正式托管须先替换本机状态存储并验收平台日志。
export async function localBff(config: Config) {
  const { env, origin, tls, script, statePath, storageKey, registration, allowed, audit } = config;
  const api = await syncGateway(env, registration, allowed);
  const store = new StateStore(statePath, storageKey, JSON.stringify(['p0-v3', env, origin]));
  try {
    const sessions = devices(store, api);
    const server = trialServer(tls, origin, 'https://' + env + '.api.tcloudbasegateway.com', script, { store, sessions });
    function report(operation: string, status: number, start: number) {
      try {
        audit({ operation, status, elapsedMs: Math.round(performance.now() - start) });
      } catch {
        // 统计异常时不回退到原始请求或异常日志。
      }
    }
    server.prependListener('request', (req, res) => {
      const start = performance.now();
      const operation = operations.find(item => item === req.url) ?? '拒绝';
      res.once('finish', () => report(operation, res.statusCode, start));
    });
    async function collect() {
      const start = performance.now();
      const failed = await sessions.expire().catch(() => 1);
      if (failed) report('远程清理未确认', 503, start);
    }
    void collect();
    const timer = setInterval(collect, 30_000).unref();
    server.once('close', () => {
      clearInterval(timer);
      store.close();
    });
    return server;
  } catch (error) {
    store.close();
    throw error;
  }
}
