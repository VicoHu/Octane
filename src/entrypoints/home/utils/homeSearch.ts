import type { Bookmark, Category } from '@/shared/types';
import { pickMostRecentMatchingTab } from '@/shared/tabs/matchUrl';
import type { OpenTab } from '../hooks/useOpenTabs';

export interface BookmarkResult {
  kind: 'bookmark';
  bookmark: Bookmark;
  category: Category;
  /** 选中后跳转到的标签页；未打开则为空。 */
  openTab?: OpenTab;
}

export interface CategoryResult {
  kind: 'category';
  category: Category;
}

export interface TabResult {
  kind: 'tab';
  tab: OpenTab;
}

export interface HomeSearchResults {
  bookmarks: BookmarkResult[];
  categories: CategoryResult[];
  tabs: TabResult[];
}

interface HomeSearchInput {
  query: string;
  categories: Category[];
  bookmarks: Bookmark[];
  openTabs: OpenTab[];
}

const normalizeQuery = (query: string) => query.trim().toLowerCase();

/** 书签的名称、网址、描述或任一 Tag 包含关键词（忽略大小写与首尾空格）。 */
export function bookmarkMatchesQuery(bookmark: Bookmark, query: string): boolean {
  const q = normalizeQuery(query);
  return [bookmark.name, bookmark.url, bookmark.description, ...bookmark.tags]
    .some((text) => text.toLowerCase().includes(q));
}

/** 名称开头匹配 → 名称包含 → 仅其他字段匹配。 */
function nameRank(name: string, q: string): number {
  const index = name.toLowerCase().indexOf(q);
  if (index === 0) return 0;
  return index > 0 ? 1 : 2;
}

function isSameUrl(a: string, b: string): boolean {
  try {
    return new URL(a).href === new URL(b).href;
  } catch {
    return false;
  }
}

/** 优先取网址完全相同的标签页，没有时取书签路径下最近使用的页面。 */
function findOpenTab(bookmark: Bookmark, openTabs: OpenTab[]): OpenTab | undefined {
  const sameUrlTabs = openTabs.filter((tab) => isSameUrl(tab.url, bookmark.url));
  return pickMostRecentMatchingTab(sameUrlTabs.length > 0 ? sameUrlTabs : openTabs, bookmark.url);
}

/** 在当前工作区的书签、分类和标签页中搜索，按类型分组返回。 */
export function searchHome({ query, categories, bookmarks, openTabs }: HomeSearchInput): HomeSearchResults {
  const q = normalizeQuery(query);
  if (!q) return { bookmarks: [], categories: [], tabs: [] };

  const categoryById = new Map(categories.map((category) => [category.id, category]));
  const bookmarkResults = bookmarks
    .flatMap((bookmark): BookmarkResult[] => {
      // 切换工作区时分类与书签先后到达，分类对不上的书签不属于当前工作区
      const category = categoryById.get(bookmark.categoryId);
      if (!category || !bookmarkMatchesQuery(bookmark, q)) return [];
      return [{ kind: 'bookmark', bookmark, category, openTab: findOpenTab(bookmark, openTabs) }];
    })
    .sort((a, b) =>
      nameRank(a.bookmark.name, q) - nameRank(b.bookmark.name, q) ||
      a.category.order - b.category.order ||
      a.bookmark.order - b.bookmark.order,
    );

  // 网址完全相同（含查询参数）的标签页已由书签结果代表，不重复列出
  const isCoveredByBookmark = (tab: OpenTab) =>
    bookmarkResults.some(({ bookmark }) => isSameUrl(bookmark.url, tab.url));

  return {
    bookmarks: bookmarkResults,
    categories: categories
      .filter((category) => category.name.toLowerCase().includes(q))
      .map((category) => ({ kind: 'category', category })),
    tabs: openTabs
      .filter((tab) => `${tab.title ?? ''}\n${tab.url}`.toLowerCase().includes(q) && !isCoveredByBookmark(tab))
      .map((tab) => ({ kind: 'tab', tab })),
  };
}
