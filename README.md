# Octane

![version](https://img.shields.io/github/v/release/VicoHu/Octane?label=版本&logo=github)
![license](https://img.shields.io/github/license/VicoHu/Octane?label=许可)
![chrome](https://img.shields.io/badge/Chrome-%E2%89%A5116-4285F4?logo=googlechrome&logoColor=white)
![stars](https://img.shields.io/github/stars/VicoHu/Octane?style=social)

**书签 + 上下文 + 安全** — 浏览器里最方便的"带上下文的书签夹"。

Octane 是一个浏览器扩展（支持 Chrome / Firefox / Edge），以固定首页标签（home tab）为书签工作台，核心价值是为每个书签提供可加密的上下文空间（备忘、凭据等）。书签是入口，上下文是价值。

## 功能

- **书签管理** — CRUD 操作，支持分类、搜索、Favicon 自动获取（本地立即显示浏览器 favicon / 首字母，公网后台异步升级高清图标 via Icon Horse；localhost / 内网地址不请求第三方，保护隐私）
- **工具栏 Popup 采集** — 任何网页一键收藏当前页（Hub 首页：用户卡 + 功能列表；保存书签 / 设置子页面，主操作「保存当前页面」视觉强调）
- **Side Panel 联动** — 在任意 http(s) 页面左击扩展图标直达侧边栏，按当前页 hostname 自动匹配书签并展示其上下文（BroadcastChannel 跨上下文同步：在 home 页改动后 Side Panel 自动刷新）
- **响应式移动端** — home 页自适应窄屏（上下文面板抽屉化、工作区应用栏、移动端触摸目标与字号优化），小屏也能顺畅管理
- **上下文系统** — 每个书签可附加多个上下文条目（备忘、凭据等），支持 Markdown 实时预览 + 标题标记
- **端到端加密** — AES-GCM-256 加密上下文字段，主密码通过 PBKDF2（600K 迭代）派生密钥，≥12 字符强度下限，是唯一加密根
- **快速解锁 PIN** — 可选的第二层解锁因子：4 位 / 6 位数字或自定义（≥4 位），代替主密码日常解锁；两步向导启用（先验证主密码再设置）；连续输错 5 次自动熔断回退主密码；「重启浏览器后仍可用 PIN 解锁」可选开启（PIN 加密信封持久化到本机，开启时明示暴力破解风险）
- **会话级解锁与自动锁定** — 密钥缓存到 `chrome.storage.session`，浏览器关闭自动清除（可选开启重启保持后由 PIN 信封快速解锁）；「自动锁定」统一设置（立即 / 1 / 5 / 15 / 60 分钟 / 永不）home 与 side panel 共用，页面不可见持续所选时长后自动锁定
- **多工作区** — 支持多工作区隔离（如：工作、个人、项目 A）
- **待办事项** — AppRail 待办入口（与主页平级）切换至三栏待办页：左侧导航（今天 / 未来 7 天 / Inbox / 清单 / 标签 / 已归档 / 废纸篓）+ 中部任务列表 + 右侧任务详情，中间分割线可拖拽调比例（桌面三栏 / 窄桌面双栏 / 移动单面板自适应）。Task / 清单 / 任务标签始终归属一个工作区，可切「所有工作区」汇总视图（仅扩大查询范围、不改归属）；支持优先级（高 / 中 / 低 / 无）、截止日期、检查项、文本搜索、筛选、排序与受约束的手动拖拽；软删除进废纸篓可恢复 / 永久删除；任务数据随全量备份与云备份同步，但不进分享包（任务为本地优先，首版不加密）
- **工作区标签隔离** — 切换工作区时自动隔离浏览器标签，4 档可选：不隔离（默认）/ 自动关闭与恢复（close）/ 折叠·省内存（hide-discard）/ 折叠·保状态（hide）。离开工作区按所选模式收纳标签（关闭或折叠为标签组 + 可选释放内存），返回时恢复（close 重开 / hide 解散组释放标签）；窗口绑定 + 会话追踪，默认关闭可在设置中心开启；首次开启弹存量告知确认，切换中显示进度（工作区项 Spinner + 进度条）
- **标签会话冷恢复** — 开启隔离（close / hide-discard / hide）后，当前工作区的标签页持续保存到本地。即使不切换工作区直接关闭浏览器，下次冷启动也会在 Chrome 原生会话稳定后非破坏式恢复：当前工作区恢复为散开标签页，关闭前仍驻留的其他工作区恢复为折叠标签组；复用 Chrome 已恢复的标签页、不删用户自建标签组、保留快照外标签页。个别恢复失败自动重试一次，仍失败时在 Home 给出数量通知与手动重试入口。标签会话仅存本机 `chrome.storage.local`，不进备份 / 云同步 / 分享包
- **分类组织** — 书签按分类组织，支持增删改
- **标签（Tag）** — 给书签打多个标签做横向归类，与分类互补（一个书签只属一个分类，但可挂多个标签）；主页书签卡展示标签，新建 / 编辑 / 移动书签与 Popup 快速保存均可录入；分类内可按标签多选筛选并与搜索组合；筛选记忆范围可在设置中配置（仅当前分类 / 当前工作区 / 当前会话）；每书签最多 20 个标签，单个 ≤32 字符
- **打开的标签页视图** — home 页 Content 加卡片式 Tabs（书签 / 标签页，默认书签）；标签页视图列出当前窗口的标签页（顺序与浏览器 tab 栏一致，自动过滤 `chrome://` 等内部页），点击直达对应 tab，可一键保存为书签到当前分类并引导添加上下文（save→context 漏斗）；已收藏的 tab 跨分类去重标注「已收藏」
- **首页搜索** — 一次搜索当前工作区的书签（名称、URL、描述、标签）、分类和当前窗口已打开的标签页，结果按类型分组；已打开的书签直接跳转，不重复打开；支持全键盘操作（`Ctrl/⌘ K` 聚焦、`Ctrl/⌘ Enter` 后台打开），左侧栏「搜索」图标可从待办页直达（加密上下文内容不参与搜索）
- **数据备份与同步** — 本地全量导入导出（JSON，覆盖式）+ 云备份恢复：S3 兼容存储（阿里云 OSS / 腾讯云 COS）与坚果云 WebDAV（凭证经主密码加密存储，策略模式可扩展其他服务商）
- **系统设置中心** — Sidebar「设置」入口弹出统一设置 Modal（左 Nav 右详情：快捷键 / 数据备份和同步 / 数据维护 / 主密码 / 关于），收纳所有设置项
- **关于与更新提示** — 设置「关于」展示版本号、分发渠道（Chrome 商店 / Edge / 手动安装）、作者与开源仓库；sidebar 常驻版本号；检测到新版本时提示；商店渠道提供「立即更新」（重载扩展生效）并以扩展管理页兜底（`onUpdateAvailable` 被动感知，零新增权限）
- **全局快捷键** — `Alt+Shift+H` 打开首页、`Alt+Shift+S` 打开侧边栏（所有标签页生效）；按键可在 `chrome://extensions/shortcuts` 自定义

## 技术栈

| 层 | 技术 |
|---|------|
| 框架 | React 19 + TypeScript 6 |
| 构建 | WXT（基于 Vite 8） |
| UI | shadcn/ui（Base UI）+ Tailwind v4 |
| 图标 | lucide-react |
| 状态管理 | Zustand 5 |
| 存储 | IndexedDB（via idb） |
| 加密 | Web Crypto API（AES-GCM-256 + PBKDF2） |
| Markdown | marked + DOMPurify |
| 测试 | Vitest + Testing Library |
| 扩展规范 | Chrome MV3 / Firefox MV2（WXT 自动适配） |

## 架构

```
┌──────────────────────────────────────────────┐
│             Home Page (React SPA)            │
│  Sidebar │ Content │ ContextList │ UnlockModal│
├──────────────────────────────────────────────┤
│              Zustand Store                   │
│  useWorkspace | useBookmarks | useCrypto     │
├──────────────────────────────────────────────┤
│              Service Layer                   │
│  WorkspaceSvc | CategorySvc | BookmarkSvc    │
│  TaskSvc | TaskListSvc | TaskTagSvc |        │
│  ChecklistItemSvc | TodoQuerySvc             │
│  ContextSvc ─────→ CryptoService            │
├──────────────────────────────────────────────┤
│           Shared Infrastructure              │
│  DB (IndexedDB) │ Markdown │ Quota Monitor   │
└──────────────────────────────────────────────┘
```

**分层原则：** UI → Store → Service → DB，加密细节（encryptedData, iv, salt）对业务层不可见，ContextService 对上层只暴露明文接口。

## 项目结构

```
octane/
├── public/
│   └── icons/                  # 扩展图标 (16/48/128px + SVG)
├── src/
│   ├── entrypoints/
│   │   ├── home/               # home 页 WXT 入口（index.html + main.tsx + 响应式布局）
│   │   │   ├── App.tsx
│   │   │   └── components/     # Sidebar / Content / BookmarkCard / ContextList /
│   │   │                       # ContextEditor / TabList / PinnedArea / PinnedManageDialog /
│   │   │                       # ManagePanel /
│   │   │                       # AppRail（工作区栏）/ ContextPanelShell（响应式抽屉）/
│   │   │                       # SettingsModal / WorkspaceCreateButton /
│   │   │                       # TodoPage（待办三栏页）/ HomePageShell / MobilePrimaryNavigation 等
│   │   ├── popup/              # 工具栏 Popup（Hub 首页 + 保存书签/设置子页面）
│   │   ├── sidepanel/          # Side Panel（hostname 联动书签 + 上下文预览）
│   │   └── background.ts       # MV3 service worker（跨上下文消息路由）
│   ├── components/
│   │   ├── ui/                 # shadcn/ui 原语（Base UI 封装，全项目组件基座）
│   │   ├── backup/             # 共享备份组件（本地导入导出 + 云备份 + 分享包导入导出，popup/home 复用）
│   │   ├── IconPicker/         # 工作区/分类图标选择
│   │   ├── UnlockModal/        # 主密码解锁弹窗（home/popup 共享）
│   │   └── BookmarkFaviconPreview/
│   ├── hooks/                  # 通用 hooks（useMediaQuery 响应式等）
│   ├── lib/                    # cn 等工具函数
│   ├── styles/                 # 全局样式 + tailwind-theme.css（DESIGN.md token → shadcn 变量）
│   ├── services/               # 业务服务层
│   ├── store/                  # Zustand 状态管理
│   └── shared/
│       ├── db/                 # IndexedDB 封装（连接管理 + 级联删除 + 配额监控）
│       ├── tabs/               # Tab 操作（URL 匹配、聚焦、pinned home tab 唤起、标签会话冷恢复 sessionContinuity）
│       ├── tasks/              # 任务领域纯函数（taskRules 规则 / taskQuery 查询投影 / todoColors 调色板）
│       ├── types/              # TypeScript 类型定义
│       └── utils/              # 工具函数（Markdown 渲染）
├── wxt.config.ts               # WXT 配置（manifest、React + Tailwind vite 插件）
└── vitest.config.ts            # 测试配置（WxtVitest 插件）
```

## 开发

```bash
# 安装依赖
pnpm install

# Chrome 开发模式（HMR）
pnpm run dev

# Firefox 开发模式
pnpm run dev:firefox

# 构建生产版本
pnpm run build              # Chrome MV3
pnpm run build:firefox      # Firefox MV2

# 打包 zip
pnpm run zip                # Chrome
pnpm run zip:firefox        # Firefox

# 运行测试
pnpm test

# 监听模式运行测试
pnpm run test:watch
```

测试规范见 [docs/standards/testing.md](docs/standards/testing.md)（Testing Trophy + Don't Mock What You Don't Own，写测试前必读）；typecheck/lint/gate 见 [AGENTS.md](AGENTS.md) 测试规范节。

## 安装到浏览器

**Chrome / Edge：**
1. `pnpm run build`
2. 打开 `chrome://extensions/`（或 `edge://extensions/`）
3. 开启"开发者模式"
4. 点击"加载已解压的扩展程序"，选择 `.output/chrome-mv3/` 目录

**Firefox：**
1. `pnpm run build:firefox`
2. 打开 `about:debugging#/runtime/this-firefox`
3. 点击"临时载入附加组件"，选择 `.output/firefox-mv2/manifest.json`

## 安全设计

- **PBKDF2** 600,000 迭代（OWASP 2023 推荐最低值）+ 每用户唯一 16 字节 salt
- **AES-GCM-256** 每次加密生成随机 IV（12 字节），提供认证加密
- **会话密钥** 存储在 `chrome.storage.session`（MV3 会话存储，浏览器关闭自动清除），从不以明文写入持久存储
- **PIN 信封机制**（对标 Bitwarden AFU/BFU）：PIN 经同参数 PBKDF2 + 独立盐派生 KEK 包装派生密钥成信封，主密钥永不明文持久化；信封默认仅存会话存储，用户显式开启「重启保持」才持久化；连续 5 次输错熔断擦除
- **Markdown XSS 防护** 使用 DOMPurify 白名单过滤 + CSP `script-src 'self'`
- **级联删除** 使用 IndexedDB 事务保证数据一致性

## 许可

待定
