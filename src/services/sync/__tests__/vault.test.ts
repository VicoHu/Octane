import 'fake-indexeddb/auto';
import * as workers from 'node:worker_threads';
import { IDBFactory } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { activateVault } from '../vault';

const x = { envId: 'poc', issuer: 'https://poc.example.invalid', sub: 'x' };
const y = { ...x, sub: 'y' };
const password = '仅用于合成样本的主密码-111';

beforeEach(() => {
  vi.stubGlobal('indexedDB', new IDBFactory());
  // jsdom 缺少 Web Locks。运行时未提供锁时只验证顺序调用，不替代浏览器并发验收。
  const locks = workers.locks ?? {
    request(_name: string, options: LockOptions | (() => Promise<unknown>), run?: () => Promise<unknown>) {
      return typeof options === 'function' ? options() : run?.();
    },
  };
  vi.stubGlobal('navigator', { locks });
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('实验资料库的离线编辑', () => {
  it('本机生成样本后重启 → 父链和密文保留且没有待传操作', async () => {
    const local = await activateVault(null);
    await local.saveSample('本机样本', password);

    const reopened = await activateVault(null);
    const { records, outbox } = await reopened.read();

    expect(records).toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: 'workspace', id: 'w1' }),
      expect.objectContaining({ kind: 'category', id: 'c1', workspaceId: 'w1' }),
      expect.objectContaining({ kind: 'bookmark', id: 'b1', categoryId: 'c1', name: '本机样本' }),
      expect.objectContaining({ kind: 'task', id: 't1', workspaceId: 'w1' }),
      expect.objectContaining({ kind: 'checklistItem', taskId: 't1' }),
      expect.objectContaining({ kind: 'encryptedContext', bookmarkId: 'b1', encryptedData: expect.any(String) }),
    ]));
    expect(outbox).toEqual([]);
  });

  it('登录但不启用同步 → 本机资料与账号库隔离，账号编辑不入队', async () => {
    const local = await activateVault(null);
    await local.saveSample('本机样本', password);

    const account = await activateVault(x);
    expect((await account.read()).records).toEqual([]);
    await account.saveSample('账号样本', password);

    expect((await account.read()).outbox).toEqual([]);
    const reopened = await activateVault(null);
    expect((await reopened.read()).records).toContainEqual(expect.objectContaining({ name: '本机样本' }));
  });

  it('换号后再登原账号 → 旧页面和迟到编辑失效，后台重启保留当前代号', async () => {
    const first = await activateVault(x);
    await first.saveSample('原编辑', password);
    const other = await activateVault(y);

    await expect(first.read()).rejects.toThrow('资料库已切换');
    expect((await other.read()).records).toHaveLength(0);
    const current = await activateVault(x);
    await expect(first.saveSample('迟到编辑', password)).rejects.toThrow('资料库已切换');
    const restarted = await activateVault(x);

    expect(current.vaultId).toBe(first.vaultId);
    expect(current.epoch).toBeGreaterThan(first.epoch);
    expect(restarted.epoch).toBe(current.epoch);
    expect((await current.read()).records).toContainEqual(expect.objectContaining({ name: '原编辑' }));
  });

  it('仅确认书签后离线编辑 → 重登原账号仍有一笔待传，其他账号看不到', async () => {
    const first = await activateVault(x);
    await first.confirm(['B']);
    await first.saveSample('离线书签', password);

    const other = await activateVault(y);
    expect((await other.read()).outbox).toHaveLength(0);
    const current = await activateVault(x);
    const { records, outbox, scopes } = await current.read();

    expect(records).toHaveLength(6);
    expect(scopes).toEqual(['B']);
    expect(outbox).toHaveLength(1);
    expect(outbox[0]?.actions.map(row => row.kind)).toEqual(['workspace', 'category', 'bookmark']);
    expect(outbox[0]?.actions).toContainEqual(expect.objectContaining({ name: '离线书签' }));
  });

  it('只选择待办 → 待传里只有待办、检查项和必要工作区', async () => {
    const account = await activateVault(x);
    await account.confirm(['T']);

    await account.saveSample('未授权的书签名称', password);
    const { outbox } = await account.read();

    expect(outbox[0]?.actions.map(row => row.kind)).toEqual(['workspace', 'task', 'checklistItem']);
    expect(JSON.stringify(outbox)).not.toContain('未授权的书签名称');
  });

  it('确认全部实验范围 → 笔记以密文入队且不含解锁材料或受保护正文', async () => {
    const account = await activateVault(x);
    await account.confirm(['B', 'T', 'E']);

    await account.saveSample('离线书签', password);
    const { outbox } = await account.read();

    expect(outbox[0]?.actions.map(row => row.kind)).toEqual([
      'workspace', 'category', 'bookmark', 'task', 'checklistItem', 'encryptedContext',
    ]);
    const sent = JSON.stringify(outbox);
    expect(sent).not.toContain(password);
    expect(sent).not.toContain('实验密文正文-111');
    expect(sent).not.toContain('"content"');
  });

  it('本机库尝试确认 → 保持未授权，不允许直接切成账号库', async () => {
    const local = await activateVault(null);

    await expect(local.confirm(['B'])).rejects.toThrow('需要登录');

    expect((await local.read()).scopes).toEqual([]);
  });

  it('入队时操作标识重复 → 新编辑整笔回滚，首笔待传仍可恢复', async () => {
    const account = await activateVault(x);
    await account.confirm(['B']);
    vi.spyOn(crypto, 'randomUUID').mockReturnValue('00000000-0000-4000-8000-000000000111');
    await account.saveSample('原稿', password);

    await expect(account.saveSample('中断稿', password)).rejects.toThrow();
    const { records, outbox } = await account.read();

    expect(records).toContainEqual(expect.objectContaining({ name: '原稿' }));
    expect(outbox).toHaveLength(1);
    expect(outbox[0]?.actions).toContainEqual(expect.objectContaining({ name: '原稿' }));
  });

  it('写入后入队前同步中断 → 重新读取时不残留半笔业务记录', async () => {
    const account = await activateVault(x);
    await account.confirm(['B']);
    vi.spyOn(IDBObjectStore.prototype, 'add').mockImplementationOnce(() => {
      throw new DOMException('模拟无法持久化', 'DataCloneError');
    });

    await expect(account.saveSample('中断稿', password)).rejects.toThrow('模拟无法持久化');
    const { records, outbox } = await account.read();

    expect(records).toHaveLength(0);
    expect(outbox).toHaveLength(0);
  });

  it('主密码不足十二字符 → 创建样本前拒绝写入', async () => {
    const account = await activateVault(x);

    await expect(account.saveSample('未保存', '12345678901')).rejects.toThrow('至少 12 个字符');

    expect((await account.read()).records).toHaveLength(0);
  });

  it('未同步书签时要求同步加密笔记 → 拒绝依赖缺失的范围', async () => {
    const account = await activateVault(x);

    await expect(account.confirm(['E'])).rejects.toThrow('授权范围无效');

    expect((await account.read()).scopes).toEqual([]);
  });

  it('已确认后重试或改范围 → 原确认可重试，变更须重建基线', async () => {
    const account = await activateVault(x);
    await account.confirm(['B', 'T']);

    await account.confirm(['T', 'B']);
    await expect(account.confirm(['B'])).rejects.toThrow('变更范围需重新预览');

    expect((await account.read()).scopes).toEqual(['B', 'T']);
  });

  it('使用不同主密码再次保存 → 拒绝覆盖原密文，保留旧编辑', async () => {
    const account = await activateVault(x);
    await account.saveSample('原样本', password);
    const original = await account.read();

    await expect(account.saveSample('新样本', '另一个仅用于实验的主密码')).rejects.toThrow('主密码验证失败');

    expect(await account.read()).toEqual(original);
  });

  it('两个页面同时首次生成样本 → 只有一个密钥版本生效，另一端需要重新读取', async () => {
    const first = await activateVault(x);
    const second = await activateVault(x);
    await first.confirm(['B', 'E']);

    const results = await Promise.allSettled([
      first.saveSample('甲', password),
      second.saveSample('乙', '另一个仅用于实验的主密码'),
    ]);

    expect(results.filter(result => result.status === 'fulfilled')).toHaveLength(1);
    expect((await second.read()).outbox).toHaveLength(1);
  });

  it('未授权编辑和首次确认交错 → 本次编辑保存在本机，不能沿用稍后的授权入队', async () => {
    const account = await activateVault(x);

    const pending = account.saveSample('确认前的编辑', password);
    await account.confirm(['B']);
    await pending;
    const current = await account.read();

    expect(current.records).toHaveLength(6);
    expect(current.outbox).toHaveLength(0);
  });

  it('两个非空账号各有同名同编号的书签 → 地址、密文、主密码和待传各自保留', async () => {
    const first = await activateVault(x);
    await first.confirm(['B', 'E']);
    await first.saveSample('合成书签', password, 'X');
    const original = await first.read();
    const other = await activateVault(y);
    await other.confirm(['B', 'E']);
    const secondPassword = '另一账号的实验主密码-111';
    await other.saveSample('合成书签', secondPassword, 'Y');
    const second = await other.read();

    expect(original.records[2]).toMatchObject({ name: '合成书签', id: 'b1', url: 'https://example.invalid/111/X' });
    expect(second.records[2]).toMatchObject({ name: '合成书签', id: 'b1', url: 'https://example.invalid/111/Y' });
    expect(second.records[5]?.encryptedData).not.toEqual(original.records[5]?.encryptedData);
    expect(second.outbox[0]?.opId).not.toEqual(original.outbox[0]?.opId);
    await expect(other.saveSample('错误编辑', password, 'Y')).rejects.toThrow('主密码验证失败');
    const reopened = await activateVault(x);
    await expect(reopened.saveSample('错误编辑', secondPassword, 'X')).rejects.toThrow('主密码验证失败');
    expect(await reopened.read()).toEqual(original);
    expect(await (await activateVault(y)).read()).toEqual(second);
  });
});
