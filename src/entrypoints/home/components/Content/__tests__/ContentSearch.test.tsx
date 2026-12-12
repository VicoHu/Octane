import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

// 仅隔离副作用边界：IndexedDB 服务、favicon 网络请求、Toast
const services = vi.hoisted(() => ({
  bookmarks: [] as import('@/shared/types').Bookmark[],
}));
vi.mock('@/services/BookmarkService', () => ({
  listBookmarks: vi.fn(async () => []),
  listBookmarksByWorkspace: vi.fn(async () => services.bookmarks),
}));
vi.mock('@/services/CategoryService', () => ({ listCategories: vi.fn(async () => []) }));
vi.mock('@/services/PinnedTabService', async (importActual) => ({
  ...(await importActual<typeof import('@/services/PinnedTabService')>()),
  listByWorkspace: vi.fn(async () => []),
}));
vi.mock('../../ContextList', () => ({ ContextList: () => null }));
vi.mock('@/hooks/useFavicon', () => ({ useFavicon: vi.fn(() => null) }));
vi.mock('@/components/ui/toast', () => ({
  Toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn(), close: vi.fn() },
}));

import type { Bookmark, Category } from '@/shared/types';
import { useBookmarks } from '@/store/useBookmarks';
import { useSearch } from '@/store/useSearch';
import { useWorkspace } from '@/store/useWorkspace';
import type { OpenTab } from '../../../hooks/useOpenTabs';
import { Content } from '../../Content';

const categories: Category[] = [
  { id: 'c1', workspaceId: 'w1', name: '工作', icon: '💼', order: 0, createdAt: 0 },
  { id: 'c2', workspaceId: 'w1', name: 'Git 教程', icon: '📚', order: 1, createdAt: 0 },
];
const bookmark = (id: string, name: string, url: string, categoryId = 'c1'): Bookmark => ({
  id, workspaceId: 'w1', categoryId, name, url, description: '', faviconUrl: '', contextCount: 0,
  hasEncryptedContext: false, order: 0, createdAt: 0, updatedAt: 0, tags: [],
});
const openTabs: OpenTab[] = [
  { tabId: 7, url: 'https://github.com/a/b', title: '项目仓库', lastAccessed: 10 },
  { tabId: 9, url: 'https://github.com/a/b/issues', title: 'Issues', lastAccessed: 20 },
  { tabId: 8, url: 'https://gitlab.com/explore', title: 'GitLab 探索', lastAccessed: 5 },
];

const tabsUpdate = vi.fn(async () => ({}));
const tabsCreate = vi.fn(async () => ({}));

const setup = () => {
  const user = userEvent.setup();
  render(<Content openTabs={openTabs} />);
  return { user, input: screen.getByPlaceholderText('搜索书签、分类或已打开页面...') };
};
const group = (name: RegExp) => screen.findByRole('group', { name });

beforeEach(() => {
  vi.clearAllMocks();
  Object.assign((globalThis as unknown as { chrome: { tabs: object } }).chrome.tabs, {
    query: vi.fn(async () => []), update: tabsUpdate, create: tabsCreate,
  });
  services.bookmarks = [
    bookmark('b1', '项目仓库', 'https://github.com/a/b', 'c2'),
    bookmark('b2', 'Git 手册', 'https://example.com/git-book'),
    bookmark('b3', '论坛', 'https://forum.example.com'),
  ];
  useBookmarks.setState({ bookmarks: [], allBookmarks: services.bookmarks, loading: false });
  useWorkspace.setState({ categories, currentCategoryId: 'c1', currentWorkspaceId: 'w1', workspaces: [] });
  useSearch.setState({ query: '' });
});

describe('首页分组搜索 — 结果面板', () => {
  it('输入关键词 → 按书签、分类、标签页分组显示，书签跨分类匹配', async () => {
    const { user, input } = setup();
    await user.type(input, 'git');

    const bookmarks = await group(/书签/);
    expect(within(bookmarks).getAllByRole('option').map((el) => el.textContent)).toEqual([
      expect.stringContaining('Git 手册'),
      expect.stringContaining('项目仓库'),
    ]);
    expect(within(await group(/分类/)).getByRole('option', { name: /Git 教程/ })).toBeInTheDocument();
    expect(within(await group(/标签页/)).getByRole('option', { name: /GitLab 探索/ })).toBeInTheDocument();
  });

  it('默认选中第一条，Enter 在新标签页打开并清空搜索', async () => {
    const { user, input } = setup();
    await user.type(input, 'git');
    await group(/书签/);
    await user.keyboard('{Enter}');

    await waitFor(() => expect(tabsCreate).toHaveBeenCalledWith(
      expect.objectContaining({ url: 'https://example.com/git-book', active: true }),
    ));
    expect(input).toHaveValue('');
    await waitFor(() => expect(screen.queryByRole('listbox')).not.toBeInTheDocument());
  });

  it('书签已打开 → 标注「已打开」，选中后跳到网址相同的标签页', async () => {
    const { user, input } = setup();
    await user.type(input, '仓库');
    const option = await screen.findByRole('option', { name: /项目仓库/ });
    expect(option).toHaveTextContent('已打开');

    await user.click(option);
    expect(tabsUpdate).toHaveBeenCalledWith(7, { active: true });
    expect(tabsCreate).not.toHaveBeenCalled();
  });

  it('方向键移动选择 → Enter 跳到选中的标签页', async () => {
    const { user, input } = setup();
    await user.type(input, '探索');
    await screen.findByRole('option', { name: /GitLab 探索/ });
    await user.keyboard('{ArrowDown}{ArrowUp}{Enter}');

    expect(tabsUpdate).toHaveBeenCalledWith(8, { active: true });
  });

  it('选中分类 → 切换到该分类的书签视图并清空搜索', async () => {
    const { user, input } = setup();
    await user.click(screen.getByRole('tab', { name: /标签页/ }));
    await user.type(input, 'git 教程');
    await user.click(await screen.findByRole('option', { name: /Git 教程/ }));

    expect(screen.getByRole('heading', { name: 'Git 教程' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /书签/ })).toHaveAttribute('aria-selected', 'true');
    expect(input).toHaveValue('');
  });

  it('Ctrl + Enter → 后台打开，保留关键词和结果面板', async () => {
    const { user, input } = setup();
    await user.type(input, '手册');
    await screen.findByRole('option', { name: /Git 手册/ });
    await user.keyboard('{Control>}{Enter}{/Control}');

    await waitFor(() => expect(tabsCreate).toHaveBeenCalledWith(
      expect.objectContaining({ url: 'https://example.com/git-book', active: false }),
    ));
    expect(input).toHaveValue('手册');
    expect(screen.getByRole('option', { name: /Git 手册/ })).toBeInTheDocument();
  });

  it('Esc 先关闭面板并保留关键词，再按一次清空', async () => {
    const { user, input } = setup();
    await user.type(input, 'git');
    await group(/书签/);

    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('listbox')).not.toBeInTheDocument());
    expect(input).toHaveValue('git');

    await user.keyboard('{Escape}');
    expect(input).toHaveValue('');
  });

  it('超过 5 条 → 先显示 5 条，选「显示其余」后展开且不关闭面板', async () => {
    services.bookmarks = Array.from({ length: 7 }, (_, i) => bookmark(`n${i}`, `笔记 ${i}`, `https://n${i}.example.com`));
    useBookmarks.setState({ allBookmarks: services.bookmarks });
    const { user, input } = setup();
    await user.type(input, '笔记');

    await user.click(await screen.findByRole('option', { name: '显示其余 2 条' }));
    expect(within(await group(/书签/)).getAllByRole('option')).toHaveLength(7);
    expect(input).toHaveValue('笔记');
  });

  it('无结果 → 说明未找到，可一键清空搜索', async () => {
    const { user, input } = setup();
    await user.click(screen.getByRole('tab', { name: /标签页/ }));
    await user.type(input, '不存在');

    expect(await screen.findByText('没有找到匹配的书签、分类或标签页')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '清空搜索' }));
    expect(input).toHaveValue('');
    expect(input).toHaveFocus();
  });

  it('下方列表仍只过滤当前分类，并说明数量范围', async () => {
    useBookmarks.setState({ bookmarks: [services.bookmarks[1]!, services.bookmarks[2]!] });
    const { user, input } = setup();
    await user.type(input, 'git');

    expect(screen.getByText(/当前分类找到 1 个/)).toBeInTheDocument();
  });
});

describe('首页分组搜索 — 左侧栏「搜索」入口', () => {
  it('请求聚焦 → 首页可见时聚焦搜索框，且只生效一次', async () => {
    const user = userEvent.setup();
    const { rerender } = render(<Content openTabs={openTabs} active={false} />);
    const input = screen.getByPlaceholderText('搜索书签、分类或已打开页面...');

    act(() => useSearch.getState().requestFocus());
    expect(input).not.toHaveFocus();

    rerender(<Content openTabs={openTabs} active />);
    expect(input).toHaveFocus();

    await user.click(screen.getByRole('tab', { name: /标签页/ }));
    rerender(<Content openTabs={openTabs} active={false} />);
    rerender(<Content openTabs={openTabs} active />);
    expect(input).not.toHaveFocus();
  });
});
