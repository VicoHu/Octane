import { create } from 'zustand';

interface SearchState {
  query: string;
  setQuery: (query: string) => void;
  clearQuery: () => void;
  /** 待聚焦首页搜索框：左侧栏「搜索」入口发起，首页可见后聚焦并清除。 */
  focusRequested: boolean;
  requestFocus: () => void;
  clearFocusRequest: () => void;
}

export const useSearch = create<SearchState>((set) => ({
  query: '',
  setQuery: (query) => set({ query }),
  clearQuery: () => set({ query: '' }),
  focusRequested: false,
  requestFocus: () => set({ focusRequested: true }),
  clearFocusRequest: () => set({ focusRequested: false }),
}));
