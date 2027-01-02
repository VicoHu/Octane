import { once } from 'node:events';
import { describe, expect, it } from 'vitest';
import { createProbe } from '../index.mts';

const origin = 'chrome-extension://abcdefghijklmnopabcdefghijklmnop';
const path = '/octane-p0-test';

async function probe(request: RequestInit, route = path) {
  const server = createProbe(origin, path).listen(0, '127.0.0.1');
  try {
    await once(server, 'listening');
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('本机端口未就绪');
    return await fetch(`http://127.0.0.1:${address.port}${route}`, request);
  } finally {
    server.close();
  }
}

describe('云函数入口探针 — 扩展来源隔离', () => {
  it('指定扩展向固定路径发送空 POST → 仅返回可识别的无缓存响应', async () => {
    const response = await probe({ method: 'POST', headers: { origin } });

    expect(response.status).toBe(204);
    expect(response.headers.get('x-octane-probe')).toBe('v1');
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(await response.text()).toBe('');
  });

  it('其他扩展或未声明来源 → 拒绝且不给予跨域许可', async () => {
    for (const headers of [{ origin: 'chrome-extension://aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa' }, undefined]) {
      const response = await probe({ method: 'POST', headers });

      expect(response.status).toBe(403);
      expect(response.headers.get('x-octane-probe')).toBe('v1');
      expect(response.headers.has('access-control-allow-origin')).toBe(false);
    }
  });

  it('指定扩展改用其他方法、路径或携带参数 → 不接受探测以外的操作', async () => {
    for (const [method, route] of [['GET', path], ['POST', path + '/rpc'], ['POST', path + '?id=1']] as const) {
      const response = await probe({ method, headers: { origin } }, route);

      expect(response.status).toBe(404);
    }
  });

  it('探针收到正文或凭据 → 拒绝处理', async () => {
    const requests: RequestInit[] = [
      { headers: { origin }, body: '合成数据' },
      { headers: { origin, authorization: 'Bearer test' } },
      { headers: { origin, cookie: 'test=1' } },
    ];
    for (const request of requests) {
      const response = await probe({ method: 'POST', ...request });

      expect(response.status).toBe(400);
      expect(await response.text()).toBe('');
    }
  });

  it('以分块传输发送未知长度的正文 → 拒绝处理', async () => {
    const request = {
      method: 'POST',
      headers: { origin },
      body: new Response('分块合成数据').body,
      duplex: 'half',
    };

    const response = await probe(request);

    expect(response.status).toBe(400);
    expect(await response.text()).toBe('');
  });

  it('缺少固定扩展来源或专用路径 → 拒绝启动', () => {
    expect(() => createProbe('', path)).toThrow('探针配置无效');
    expect(() => createProbe('*', path)).toThrow('探针配置无效');
    expect(() => createProbe(origin, '/')).toThrow('探针配置无效');
  });
});
