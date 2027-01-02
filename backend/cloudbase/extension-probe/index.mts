import { createServer } from 'node:http';

export function createProbe(origin: string, path: string) {
  if (!/^chrome-extension:\/\/[a-p]{32}$/.test(origin) || !/^\/octane-p0-[a-z0-9]+$/.test(path)) {
    throw new Error('探针配置无效');
  }
  return createServer((request, response) => {
    response.setHeader('cache-control', 'no-store');
    response.setHeader('x-octane-probe', 'v1');
    if (request.method !== 'POST' || request.url !== path) {
      response.writeHead(404).end();
      return;
    }
    const headers = request.headers;
    if (
      headers.authorization !== undefined ||
      headers.cookie !== undefined ||
      headers['transfer-encoding'] !== undefined ||
      (headers['content-length'] ?? '0') !== '0'
    ) {
      response.writeHead(400).end();
      return;
    }
    response.writeHead(headers.origin === origin ? 204 : 403).end();
  });
}

if (import.meta.main) {
  createProbe(process.env.PROBE_ORIGIN ?? '', process.env.PROBE_PATH ?? '').listen(9000, '0.0.0.0');
}
