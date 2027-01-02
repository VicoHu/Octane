import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest';
import { browser } from 'wxt/browser';
import * as database from '@/shared/db/database';

let listener: Parameters<typeof browser.runtime.onMessage.addListener>[0];

beforeAll(async () => {
  vi.stubEnv('OCTANE_P0', '1');
  vi.spyOn(browser.runtime.onMessage, 'addListener').mockImplementation(fn => { listener = fn; });
  await import('@/entrypoints/background');
});

afterAll(() => vi.unstubAllEnvs());
afterEach(() => vi.restoreAllMocks());

it('P0 在 Chrome 116 保留全量导入的应答通道，直到数据写入返回结果', async () => {
  vi.spyOn(database, 'replaceAllDataRaw').mockRejectedValue(new Error('写入失败'));
  const reply = vi.fn();

  expect(listener({ type: 'octane:apply-import', data: {} }, {}, reply)).toBe(true);
  await vi.waitFor(() => expect(reply).toHaveBeenCalledWith({ ok: false, error: '写入失败' }));
});

it('P0 在 Chrome 116 通过回调返回分享导入的合并数量', async () => {
  vi.spyOn(database, 'getAll').mockResolvedValue([]);
  vi.spyOn(database, 'getByKey').mockResolvedValue(undefined);
  vi.spyOn(database, 'mergeImportRaw').mockResolvedValue(undefined);
  vi.spyOn(database, 'broadcastChange').mockImplementation(() => {});
  vi.spyOn(database, 'broadcastImport').mockImplementation(() => {});
  const reply = vi.fn();
  const data = { workspaces: [], categories: [], bookmarks: [], contexts: [], pinnedTabs: [], cryptoMetadata: null };
  const selection = { workspaceIds: [], categoryIds: [] };

  expect(listener({ type: 'octane:apply-share-import', data, selection }, {}, reply)).toBe(true);
  await vi.waitFor(() => expect(reply).toHaveBeenCalledWith({
    ok: true, result: { workspaces: 0, categories: 0, bookmarks: 0, skippedEncrypted: 0 },
  }));
});

it('P0 不占用其他消息的应答通道', () => {
  const reply = vi.fn();
  expect(listener({ type: 'other' }, {}, reply)).toBeUndefined();
  expect(reply).not.toHaveBeenCalled();
});
