import { describe, expect, it } from 'vitest';
import type { Bookmark, Category } from '@/shared/types';
import type { OpenTab } from '../../hooks/useOpenTabs';
import { searchHome } from '../homeSearch';

const category = (id: string, name: string, order = 0): Category => ({
  id, workspaceId: 'w1', name, icon: '📁', order, createdAt: 0,
});
const bookmark = (id: string, name: string, url: string, extra: Partial<Bookmark> = {}): Bookmark => ({
  id, workspaceId: 'w1', categoryId: 'c1', name, url, description: '', faviconUrl: '',
  contextCount: 0, hasEncryptedContext: false, order: 0, createdAt: 0, updatedAt: 0, tags: [], ...extra,
});
const tab = (tabId: number, url: string, title: string, lastAccessed = 0): OpenTab => ({
  tabId, url, title, lastAccessed,
});

const categories = [category('c1', '工作', 0), category('c2', 'Git 教程', 1)];
const search = (query: string, bookmarks: Bookmark[] = [], openTabs: OpenTab[] = []) => {
  const results = searchHome({ query, categories, bookmarks, openTabs });
  return {
    bookmarks: results.bookmarks.map((r) => r.bookmark.id),
    categories: results.categories.map((r) => r.category.id),
    tabs: results.tabs.map((r) => r.tab.tabId),
    raw: results,
  };
};

describe('searchHome — 当前工作区分组搜索', () => {
  it('同时匹配各分类的书签、分类名称和标签页', () => {
    const result = search(
      'git',
      [
        bookmark('b1', '项目仓库', 'https://github.com/a/b'),
        bookmark('b2', 'Git 手册', 'https://example.com/book', { categoryId: 'c2' }),
        bookmark('b3', '论坛', 'https://forum.example.com'),
      ],
      [tab(1, 'https://gitlab.com/x', 'GitLab'), tab(2, 'https://news.example.com', '新闻')],
    );

    expect(result.bookmarks).toEqual(['b2', 'b1']);
    expect(result.categories).toEqual(['c2']);
    expect(result.tabs).toEqual([1]);
  });

  it('书签按名称、网址、描述、Tag 匹配，忽略大小写和首尾空格', () => {
    const bookmarks = [
      bookmark('name', 'React 文档', 'https://a.example.com'),
      bookmark('url', '文档', 'https://react.dev'),
      bookmark('desc', '笔记', 'https://b.example.com', { description: '学 react 时的记录' }),
      bookmark('tag', '教程', 'https://c.example.com', { tags: ['React'] }),
      bookmark('none', '无关', 'https://d.example.com'),
    ];

    expect(search('  REACT ', bookmarks).bookmarks.sort()).toEqual(['desc', 'name', 'tag', 'url']);
  });

  it('名称开头匹配排最前，其次名称包含，最后是其他字段匹配', () => {
    const result = search('doc', [
      bookmark('url', '手册', 'https://docs.example.com'),
      bookmark('contains', 'React Docs', 'https://a.example.com'),
      bookmark('starts', 'Docker', 'https://b.example.com'),
    ]);

    expect(result.bookmarks).toEqual(['starts', 'contains', 'url']);
  });

  it('空白关键词不返回任何结果', () => {
    const result = search('   ', [bookmark('b1', '工作', 'https://a.example.com')], [tab(1, 'https://a.example.com', 'A')]);

    expect(result).toMatchObject({ bookmarks: [], categories: [], tabs: [] });
  });

  it('书签带上所属分类和会跳转到的标签页：没有相同网址时取其下最近使用的页面', () => {
    const recent = tab(2, 'https://github.com/a/b/issues', 'Issues', 20);
    const result = search(
      '仓库',
      [bookmark('b1', '仓库', 'https://github.com/a/b'), bookmark('b2', '仓库备份', 'https://gitee.com/a/b')],
      [tab(1, 'https://github.com/a/b/pulls', 'Pulls', 10), recent],
    );

    expect(result.raw.bookmarks[0]).toMatchObject({ category: { id: 'c1' }, openTab: recent });
    expect(result.raw.bookmarks[1]!.openTab).toBeUndefined();
  });

  it('分类不在当前工作区的书签不出现（切换工作区时数据可能先后到达）', () => {
    expect(search('旧', [bookmark('old', '旧工作区书签', 'https://a.example.com', { categoryId: 'other' })]).bookmarks)
      .toEqual([]);
  });
});

describe('searchHome — 书签与标签页去重', () => {
  it('网址完全相同 → 只保留书签', () => {
    const result = search(
      'github',
      [bookmark('b1', 'GitHub', 'https://github.com')],
      [tab(1, 'https://github.com/', 'GitHub')],
    );

    expect(result.bookmarks).toEqual(['b1']);
    expect(result.tabs).toEqual([]);
  });

  it('仅查询参数不同 → 标签页照常显示', () => {
    const result = search(
      'video',
      [bookmark('b1', 'Video 1', 'https://video.example.com/watch?v=1')],
      [tab(1, 'https://video.example.com/watch?v=2', 'Video 2')],
    );

    expect(result.tabs).toEqual([1]);
  });

  it('同站还有更近使用的页面 → 书签仍指向网址相同的标签页，其他页面照常显示', () => {
    const result = search(
      'github',
      [bookmark('b1', 'GitHub', 'https://github.com')],
      [tab(1, 'https://github.com/', 'GitHub', 10), tab(2, 'https://github.com/a/b', 'github repo', 20)],
    );

    expect(result.raw.bookmarks[0]!.openTab?.tabId).toBe(1);
    expect(result.tabs).toEqual([2]);
  });
});
