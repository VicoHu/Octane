// @vitest-environment node
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer, request, type IncomingMessage } from 'node:http';
import { tmpdir } from 'node:os';
import { text } from 'node:stream/consumers';
import { join } from 'node:path';
import { expect, it, onTestFinished, vi } from 'vitest';
import { localBff } from '../local.mts';

it('受控服务收到非法地址和敏感输入 → 响应和统计中均不回显，仅记录固定事件', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'octane-local-'));
  const audit = vi.fn();
  const env = 'octane-test-abc';
  const base = 'https://' + env + '.api.tcloudbasegateway.com';
  const origin = 'chrome-extension://abcdefghijklmnopabcdefghijklmnop';
  vi.stubGlobal('fetch', vi.fn()
    .mockResolvedValueOnce(Response.json({ issuer: base, jwks_uri: base + '/auth/v1/certs' }))
    .mockResolvedValueOnce(Response.json({ keys: [] })));
  onTestFinished(() => { vi.unstubAllGlobals(); rmSync(dir, { recursive: true, force: true }); });
  const server = await localBff({
    tls: {}, env, origin, script: '', statePath: join(dir, 'db'),
    storageKey: randomBytes(32), registration: randomBytes(32).toString('base64url'), audit,
  });
  const loop = createServer((req, res) => server.emit('request', req, res)).listen(0, '127.0.0.1');
  onTestFinished(async () => {
    await loop[Symbol.asyncDispose]();
    await new Promise<void>(resolve => server.close(() => resolve()));
  });
  await once(loop, 'listening');
  const address = loop.address();
  if (!address || typeof address === 'string') throw new Error('未监听');
  const req = request({
    host: '127.0.0.1', port: address.port, method: 'POST', path: '/verify?secret=marker',
    headers: { host: 'localhost:8080', origin, authorization: 'Bearer marker', 'content-type': 'application/json' },
  });
  req.end(JSON.stringify({ code: 'marker' }));
  const [res] = await once(req, 'response') as [IncomingMessage];
  expect(await text(res)).toBe('');

  expect(res.statusCode).toBe(403);
  expect(res.headers['cache-control']).toBe('no-store');
  expect(audit.mock.calls).toEqual([[{ operation: '拒绝', status: 403, elapsedMs: expect.any(Number) }]]);
});
