import React, { useMemo, useRef, useState } from 'react';
import { Search, X } from 'lucide-react';
import {
  Autocomplete,
  AutocompleteCollection,
  AutocompleteContent,
  AutocompleteEmpty,
  AutocompleteGroup,
  AutocompleteInput,
  AutocompleteItem,
  AutocompleteLabel,
  AutocompleteList,
} from '@/components/ui/autocomplete';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useFavicon } from '@/hooks/useFavicon';
import { cn } from '@/lib/utils';
import { normalizeUrl } from '@/shared/tabs/matchUrl';
import { isSafeFavIcon } from '@/shared/tabs/safeFavIcon';
import type { Bookmark } from '@/shared/types';
import { useBookmarks } from '@/store/useBookmarks';
import { useSearch } from '@/store/useSearch';
import { useWorkspace } from '@/store/useWorkspace';
import type { OpenTab } from '../../hooks/useOpenTabs';
import { searchHome, type BookmarkResult, type CategoryResult, type TabResult } from '../../utils/homeSearch';
import styles from './index.module.css';

/** 每组默认显示条数，其余由「显示其余 N 条」展开。 */
const GROUP_LIMIT = 5;

type Result = BookmarkResult | CategoryResult | TabResult;
type GroupKey = Result['kind'];
interface MoreItem {
  kind: 'more';
  group: GroupKey;
  hiddenCount: number;
}
type Item = Result | MoreItem;
interface ItemGroup {
  key: GroupKey;
  label: string;
  total: number;
  items: Item[];
}

/** 键盘与鼠标事件共有的修饰键：Ctrl/⌘ 表示在后台打开。 */
export interface ModifierKeys {
  ctrlKey: boolean;
  metaKey: boolean;
}

interface HomeSearchProps {
  openTabs: OpenTab[];
  inputRef: React.RefObject<HTMLInputElement | null>;
  onOpenBookmark: (bookmark: Bookmark, keys: ModifierKeys) => void;
  onOpenTab: (tab: OpenTab, keys: ModifierKeys) => void;
  onSelectCategory: (categoryId: string) => void;
}

const itemKey = (item: Item) => {
  switch (item.kind) {
    case 'bookmark': return item.bookmark.id;
    case 'category': return item.category.id;
    case 'tab': return item.tab.tabId;
    case 'more': return 'more';
  }
};

/** 首页搜索框：按书签、分类、标签页分组给出当前工作区的匹配结果。 */
export function HomeSearch({ openTabs, inputRef, onOpenBookmark, onOpenTab, onSelectCategory }: HomeSearchProps) {
  const categories = useWorkspace((s) => s.categories);
  const bookmarks = useBookmarks((s) => s.allBookmarks);
  const query = useSearch((s) => s.query);
  const setQuery = useSearch((s) => s.setQuery);
  const [open, setOpen] = useState(false);
  const [expanded, setExpanded] = useState<GroupKey[]>([]);
  const highlightedRef = useRef<Item | undefined>(undefined);

  const groups = useMemo(() => {
    const results = searchHome({ query, categories, bookmarks, openTabs });
    const toGroup = (key: GroupKey, label: string, all: Result[]): ItemGroup => {
      const hiddenCount = expanded.includes(key) ? 0 : Math.max(0, all.length - GROUP_LIMIT);
      const items: Item[] = hiddenCount > 0
        ? [...all.slice(0, GROUP_LIMIT), { kind: 'more', group: key, hiddenCount }]
        : all;
      return { key, label, total: all.length, items };
    };
    return [
      toGroup('bookmark', '书签', results.bookmarks),
      toGroup('category', '分类', results.categories),
      toGroup('tab', '标签页', results.tabs),
    ].filter((group) => group.total > 0);
  }, [bookmarks, categories, expanded, openTabs, query]);

  const panelOpen = open && query.trim() !== '';

  const changeQuery = (next: string) => {
    setExpanded([]);
    setQuery(next);
  };

  const select = (item: Item, keys: ModifierKeys) => {
    if (item.kind === 'more') {
      setExpanded((prev) => [...prev, item.group]);
      return;
    }
    if (item.kind === 'category') {
      onSelectCategory(item.category.id);
    } else {
      const background = keys.ctrlKey || keys.metaKey;
      if (item.kind === 'tab') onOpenTab(item.tab, keys);
      else if (item.openTab && !background) onOpenTab(item.openTab, keys);
      else onOpenBookmark(item.bookmark, keys);
      // 后台打开时保留面板，便于连续打开多条结果
      if (background) return;
    }
    setOpen(false);
    changeQuery('');
  };

  return (
    <div className={cn('relative', styles.searchInput)}>
      <Autocomplete
        items={groups}
        mode="none"
        autoHighlight
        openOnInputClick
        open={panelOpen}
        onOpenChange={(nextOpen, details) => {
          // 选中后是否关闭由 select 决定（展开更多、后台打开时保持打开）
          if (details.reason !== 'item-press') setOpen(nextOpen);
        }}
        value={query}
        onValueChange={(next, details) => {
          // 选中结果是跳转动作，不把结果文字回填到输入框
          if (details.reason !== 'item-press') changeQuery(next);
        }}
        onItemHighlighted={(item) => { highlightedRef.current = item; }}
      >
        <Search className="pointer-events-none absolute top-1/2 left-2 size-4 -translate-y-1/2 opacity-50" />
        <AutocompleteInput
          ref={inputRef}
          render={<Input className="pr-8 pl-8" />}
          placeholder="搜索书签、分类或已打开页面..."
          onKeyDown={(event) => {
            // 组件会忽略带修饰键的 Enter，后台打开需自行处理
            if (event.key === 'Enter' && (event.ctrlKey || event.metaKey) && panelOpen && highlightedRef.current) {
              event.preventDefault();
              select(highlightedRef.current, event);
            }
          }}
        />
        {query && (
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            onClick={() => changeQuery('')}
            className="absolute top-1/2 right-1 -translate-y-1/2 opacity-50 hover:opacity-100"
            aria-label="清除搜索"
          >
            <X />
          </Button>
        )}
        {!query && <kbd className={styles.searchShortcut}>⌘ K</kbd>}
        <AutocompleteContent align="end" className="max-h-[min(30rem,var(--available-height))] min-w-80">
          <AutocompleteEmpty>没有找到匹配的书签、分类或标签页</AutocompleteEmpty>
          {groups.length === 0 && (
            <Button
              variant="outline"
              size="sm"
              className="mb-4 self-center"
              onClick={() => {
                changeQuery('');
                inputRef.current?.focus();
              }}
            >
              清空搜索
            </Button>
          )}
          <AutocompleteList>
            {(group: ItemGroup) => (
              <AutocompleteGroup key={group.key} items={group.items}>
                <AutocompleteLabel className="flex gap-1.5">
                  {group.label}
                  <span className="tabular-nums">{group.total}</span>
                </AutocompleteLabel>
                <AutocompleteCollection>
                  {(item: Item) => (
                    <AutocompleteItem key={itemKey(item)} value={item} onClick={(event) => select(item, event)}>
                      <ResultContent item={item} />
                    </AutocompleteItem>
                  )}
                </AutocompleteCollection>
              </AutocompleteGroup>
            )}
          </AutocompleteList>
        </AutocompleteContent>
      </Autocomplete>
    </div>
  );
}

function ResultContent({ item }: { item: Item }) {
  switch (item.kind) {
    case 'more':
      return <span className="pl-7 text-muted-foreground group-data-highlighted/autocomplete-item:text-secondary-foreground">显示其余 {item.hiddenCount} 条</span>;
    case 'category':
      return (
        <>
          <span className="flex size-5 shrink-0 items-center justify-center" aria-hidden="true">{item.category.icon}</span>
          <span className="truncate">{item.category.name}</span>
        </>
      );
    case 'bookmark':
      return <BookmarkResultContent result={item} />;
    case 'tab':
      return <TabResultContent tab={item.tab} />;
  }
}

function BookmarkResultContent({ result: { bookmark, category, openTab } }: { result: BookmarkResult }) {
  const favicon = useFavicon(bookmark.url, openTab?.favIconUrl);
  return (
    <>
      <ResultIcon name={bookmark.name} src={favicon?.src} onError={favicon?.onError} />
      <ResultText title={bookmark.name} detail={`${displayUrl(bookmark.url)} · ${category.name}`} />
      {openTab && <Badge variant="secondary">已打开</Badge>}
    </>
  );
}

function TabResultContent({ tab }: { tab: OpenTab }) {
  const [failed, setFailed] = useState(false);
  const url = displayUrl(tab.url);
  const title = tab.title?.trim() || url;
  // 未收藏的页面只用浏览器已有的图标，不向第三方请求
  const src = isSafeFavIcon(tab.favIconUrl) && !failed ? tab.favIconUrl : undefined;
  return (
    <>
      <ResultIcon name={title} src={src} onError={() => setFailed(true)} />
      <ResultText title={title} detail={url} />
    </>
  );
}

function ResultIcon({ name, src, onError }: {
  name: string;
  src?: string;
  onError?: React.ReactEventHandler<HTMLImageElement>;
}) {
  return src ? (
    <img src={src} alt="" className="size-5 shrink-0 rounded-sm object-contain" onError={onError} />
  ) : (
    <span
      className="flex size-5 shrink-0 items-center justify-center rounded-sm bg-primary-light text-xs font-medium text-primary-text"
      aria-hidden="true"
    >
      {name.charAt(0).toUpperCase()}
    </span>
  );
}

function ResultText({ title, detail }: { title: string; detail: string }) {
  return (
    <span className="flex min-w-0 flex-1 flex-col">
      <span className="truncate">{title}</span>
      <span className="truncate text-xs text-muted-foreground group-data-highlighted/autocomplete-item:text-secondary-foreground">{detail}</span>
    </span>
  );
}

function displayUrl(url: string): string {
  return normalizeUrl(url)?.replace(/\/$/, '') ?? url;
}
