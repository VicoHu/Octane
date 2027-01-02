# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/).

## [Unreleased] - 待确定

### Internal

- **受控同步入口（#111）** —— 独立 P0 构建分开处理登录、服务端验码和同步确认。新增加密会话、设备登记与单端撤销、普通用户 RPC 和回滚测试。仅完成本机合成联调，发行包仍不启用云同步。
- **邮箱注册实测（#111）** —— 验证隔离环境中的单次邮箱注册和密码重登，记录普通会话缺少明确邮箱验证标记的限制。同步授权仍关闭。
- **云同步实验中断恢复（#111）** —— 合成设备在会话落盘后登记，重登须重新确认同步。补测兑换和刷新应答丢失、浏览器与服务重启、退出清理失败及单端撤销，记录托管限制和预算停止线。
- **云同步实验兼容性（#111）** —— 保留 Chrome 116 的本机功能。P0 构建在浏览器无法确认凭据保护时提示升级并停用云入口，修复旧版浏览器导入成功却提示失败的问题。发行包未改动。
- **账号与跨设备云同步 P0 验证（#111）** —— 新增独立实验构建、鉴权适配器、合成资料库、PostgreSQL 身份探针和临时云函数入口探针，修正令牌刷新请求。验证合成账号的一次性登录交接、双端刷新重启、单条书签传输与单端撤销，记录权限和费用边界。发行版继续仅在本机管理资料，未开放账号同步。
- **账号与跨设备云同步 P0 设计（#111）** —— 补充技术规格、PoC 验证计划和分阶段任务清单，明确首次授权、智能合并、账号隔离与恢复的验收条件。本次仅更新设计文档。

## [0.3.2.0] - 2026-12-13

### Added

- **首页分组搜索（#108）** —— 搜索框现在能一次搜到当前工作区所有分类的书签、分类和已打开的标签页，输入时按类型分组显示。已打开的书签会标注「已打开」，选中后直接跳过去，不重复打开。全程可用键盘操作：`Ctrl/⌘ K` 聚焦、方向键选择、`Enter` 打开、`Ctrl/⌘ Enter` 在后台打开、`Esc` 关闭。左侧栏「搜索」图标同时启用，在待办页也能一键回到首页搜索。此前只能搜当前分类的书签。

### Changed

- **界面控件恢复标准尺寸（#107）** —— 按钮、输入框、下拉框等控件此前被整体缩小了约 12.5%（按钮高 31.5px、文字 12.25px），看着偏小、不好点。现在恢复为高 36px、文字 14px，首页、待办、设置、弹窗和侧边栏同步生效。
- **书签卡片更容易分辨（#110）** —— 卡片上的网址由只显示域名改为「域名 + 路径」，同一网站的多个书签能直接看出区别；放不下时省略中间，保留结尾。已打开的书签除左侧绿线外，还会写明「已打开」。中文网址显示原文，不再是一串编码，首页搜索结果同样适用。
- **首页「书签 / 标签页」切换靠左排列（#107）** —— 两个切换项不再各占半屏，宽屏下切换时视线和鼠标移动更短。
- **左侧栏未开放入口增加说明（#107）** —— 「打开标签页」图标悬停时提示「即将推出」；移除底部没有功能的空头像，以及书签列表上方容易误认为排序按钮的「拖拽排序 · 最近更新」文字。

### Fixed

- **首页当前视图缺少选中标识（#107）** —— 「书签 / 标签页」当前项的绿色下划线一直没有显示，只能靠字体粗细分辨。现在正常显示。
- **其他页面改动书签后首页数据未更新（#108）** —— 在侧边栏等页面新增、修改书签，或导入数据后，首页的标签页「已收藏」标记可能仍是旧的。现在会立即更新，搜索也能马上找到新书签。

### Internal

- **`DESIGN.md` 控件尺寸与代码对齐（#107）** —— 标准控件高由文档记录的 40px 更正为实际的 36px（小档 32px、大档 40px），并注明 14px 正文基准只设在 `body`。
- **修复编辑书签用例偶发失败（#110）** —— Semi 下拉框要等关闭动画结束才写入选中值，而 jsdom 不触发 `animationend`，机器繁忙时用例会随机失败并拦住推送。测试中改为关闭下拉动画；产品行为不变。

## [0.3.1.2] - 2026-12-12

### Fixed

- **修改主密码后云同步配置丢失（#105）** —— 修改主密码后，已保存的坚果云 / S3 配置会因无法解密而显示为空，上传和恢复也会失败。现在修改主密码时云配置会一并换用新密码加密，无需重新填写；恢复来自不同主密码的备份后，旧配置确实无法解密，云同步页会明确提示重新填写并保存，不再静默显示空表单。
- **从云恢复后快速解锁 PIN 失效（#104）** —— 从云端或本地文件恢复备份时，备份里的加密元数据会覆盖本机的 PIN 配置，导致原 PIN 用不了、只能输主密码。现在恢复备份、导入分享包都保留本机 PIN；只有备份来自不同主密码时才停用 PIN（旧 PIN 已无法解开新数据），用主密码解锁后重新设置即可。

### Internal

- **Agent 入口统一为 AGENTS.md（#103）** —— `CLAUDE.md` 改为指向 `AGENTS.md` 的软链接，项目规则只维护一份；新增「CHANGELOG 规范」：每个需求完成后把条目写入 `[Unreleased] - 待确定` 段，版本号由 `octane-release-prep` 发版时填写。
- **启用 Matt Pocock skills（#102）** —— 以项目级插件启用 `mattpocock-skills`，领域词汇表 `CONTEXT.md` 改名为 `GLOSSARY.md` 以便其识别，并同步各处引用。

## [0.3.1.1] - 2026-12-11

### Fixed

- **Group 保活工作区标签冷启动恢复失败（#98）** —— 隔离设为「折叠 · 省内存」或「折叠 · 保状态」时，重启浏览器后如果有标签没被 Chromium 原生恢复、需要 Octane 补建，补建会因位置参数被 Chromium 拒绝而失败：Home 提示恢复失败，点「重试」也补不齐。现在按目标窗口的实际标签数补建，冷启动恢复和手动重试都能补齐缺失的标签；已被 Chromium 恢复的标签照常复用，不会重复创建。

### Internal

- **发版自动化（#101）** —— 推送 `v*` tag 后由 CI（`.github/workflows/release.yml`）打包 chrome MV3 zip 并创建 GitHub Release，Release 说明由 `scripts/release-notes.mjs` 从 CHANGELOG 生成；`scripts/build-extension.mjs` 新增 `--zip`。新增 `octane-versioning`（版本号规则）、`octane-release-prep`（发版准备）、`octane-tag`（打 tag 前置检查）三个 skill。
- **UI 设计 skill 替换（#100）** —— 移除 `ui-ux-pro-max`、`taste-skill`，改用 Impeccable 4.9.1，同步更新 AGENTS.md / CLAUDE.md 中的使用指引。

## [0.3.1.0] - 2026-09-22

### Added

- **快速解锁 PIN（#96）** —— 可选的第二层解锁因子，解决「主密码太长、日常解锁繁琐」：设置中心「主密码」页新增「快速解锁 PIN」分区，支持 4 位数字 / 6 位数字 / 自定义（≥4 位任意字符）三档。主密码保持 ≥12 字符强度要求、仍是唯一加密根，PIN 只用于解锁；启用 / 修改 / 关闭 PIN 均需主密码确认（防离席劫持）。PIN 经 PBKDF2-SHA256（600,000 迭代、独立随机盐）派生 KEK 包装派生密钥成「信封」——主密钥永不明文持久化（对标 Bitwarden AFU/BFU 模式）。
  - **启用流程为两步向导**：第 1 步验证主密码（完整 PBKDF2 + verifier 校验，密码验证即焚），第 2 步选择形态（RadioGroup：6 位推荐 / 4 位 / 自定义，附推荐语）并设置，支持「上一步」返回；关闭 PIN 保持单步。多步带步骤指示（aria-current）、异步提交防双击、错误就近显示、输入均 label 关联。4 位 / 6 位数字形态的 PIN 输入为分格方框（InputOTP，每位一格自动跳格、支持整段粘贴），设置弹窗内明文展示、解锁弹窗保持掩码。
  - **重启保持（默认关）**：「重启浏览器后仍可用 PIN 解锁」独立开关，开启后信封持久化到 `chrome.storage.local`，日常彻底告别重启重输主密码；开启时与设置页均明示离线暴力破解风险（4 位 PIN 仅 1 万种组合），弱组合（4 位 PIN + 永不自动锁定 + 重启保持）触发最强警示文案。
  - **熔断**：连续输错 5 次 PIN 自动停用 PIN、擦除信封并回退主密码；失败计数持久化（刷新 / 重启不重置），成功解锁即清零。
  - **解锁弹窗 PIN 优先**：home 与 sidepanel 解锁弹窗在 PIN 可用时默认显示 PIN 输入 + 「使用主密码」一键回退；首次设置、PIN 熔断后直接主密码。sidepanel 防偷看语义保留（解信封即验证）。
  - **修改主密码联动**：改密弹窗在 PIN 启用时要求填写当前 PIN（先解旧信封验证，输错则整个改密原子失败），信封随新密钥自动重建（改密不必重设 PIN）。

### Changed

- **统一自动锁定（#96）** —— 原仅 sidepanel 可配的「失焦宽限（grace）+ 最长解锁时长（hardCap）」双参数模型，合并为单一「自动锁定」设置（立即 / 1 / 5 / 15 / 60 分钟 / 永不），语义 = 页面不可见持续 X 后锁定，**home 与 sidepanel 共用**；home 由此首次获得自动锁定能力（原为解锁后直到关浏览器才锁）。默认「永不 + 重启锁定」精确复刻原 home 行为。
- **存量迁移**：旧 sidepanel TTL 配置读取时自动迁移——grace 归入最近档位（如 7 分钟 → 5 分钟），从未配置过的用户得到新默认「永不」（方向为放宽）；hardCap 废弃。
- **PRIVACY.md**：第 3 节如实披露 PIN 信封与重启保持选项的本地存储行为及风险。

### Removed

- 「最长解锁时长（hardCap）」设置及其配置项（防「正在使用却突然被锁」的打断；其防护场景与闲置锁定重叠，决策记录见 `docs/adr/0003-pin-envelope-unlock.md`）。

## [0.3.0.0] - 2026-08-04

### Added

- **标签页按工作区过滤** —— 隔离行为非「不隔离」（close / hide-discard / hide）时，主页「标签页」视图及所有消费「已打开标签页」数据的功能（书签卡片「已打开」绿点、书签点击跳转、常驻标签区跳转匹配）只看**当前工作区上下文**的标签页；「不隔离」档保持现状。过滤下沉到标签页数据源 hook 单点，消费方零改动；工作区标识组复用 `tabGroupIdentity` 的 wsHash 后缀精确判定（不依赖正则启发式），游离标签页与用户手建组一律保留。补标签组事件（`tabGroups` onCreated/onUpdated/onMoved）与工作区切换刷新，折叠组变化即时生效。
- **标签页 / 书签计数 badge** —— 内容区视图切换 button 补对照计数：`标签页 {n} / 已存{m}`（n 为过滤后标签页数，m 为其中已存为书签数）、`书签 {n} / 激活{m}`（n 为当前搜索 + Tag 筛选下书签数，m 为其中匹配到当前工作区标签页数）。两个计数复用同一 `bookmarkMatchesOpenTab` 口径（仅遍历方向不同），与「已收藏」去重 / 绿点同源；m=0 始终显示，避免宽度抖动。
- **主动检测更新入口** —— 两处入口复用同一共享检测逻辑：① 主页 sidebar 版本号改为可点击（loading → 固定 5 秒 → 单次 toast「发现新版本 vX」/「已是最新版本」）；② 设置「关于」新增独立「检测更新」按钮（loading → 刷新 UpdateStatus，不弹 toast）。共享逻辑只信 background `onUpdateAvailable` 广播 → `usePendingUpdate`，丢弃不可靠的 `requestUpdateCheck` 状态；manual（手动安装）渠道 sidebar 走引导 toast、关于页不显示按钮，保持「前往 GitHub Releases」引导。
- **待办事项页面** —— AppRail 待办入口（与主页平级）切换至全新待办工作台，与书签共享工作区边界。三栏布局（左侧导航 / 中部任务列表 / 右侧任务详情），分割线可拖拽调比例，桌面三栏 / 窄桌面双栏 / 移动单面板自适应。
  - **任务管理**：创建、查看、编辑、完成 / 取消、跨清单 / 跨工作区移动、软删除进废纸篓、恢复、永久删除；四档优先级（高 / 中 / 低 / 无）、单一截止日期、轻量检查项、文本搜索、筛选、排序与受约束的手动拖拽。
  - **清单与标签**：清单可创建 / 重命名 / 着色 / 排序 / 归档 / 恢复 / 受约束永久删除；任务标签（独立于书签标签）可创建 / 重命名 / 着色 / 排序 / 删除 / 单标签过滤。
  - **导航视图**：今天、未来 7 天、Inbox（未归入清单的任务）、各清单、各标签、已归档清单、废纸篓；可切换「所有工作区」汇总视图（仅扩大查询范围，Task / 清单 / 标签始终归属单一工作区）。
  - **草稿保护**：任务详情编辑采用草稿暂存 + 串行提交，切换任务 / 工作区 / 关闭 / 移动返回 / 响应式断点切换前自动保存，防编辑丢失。

### Changed

- **DB schema v6→v7**：新增 5 个待办 object store（tasks / taskLists / checklistItems / taskTags / taskTagAssignments，含复合唯一索引、by-containerKey / by-listId / by-dueDate / by-deletedAt 索引、分配复合主键），升级事务内创建、不迁移既有数据；删除工作区时单事务级联清理全部待办。
- **备份格式 v5→v6**：备份文件含待办 5 表；v6 严格校验（工作区交叉引用、工作区局部清单 / 标签名唯一、containerKey 一致、检查项归属、标签分配工作区匹配、每任务 ≤20 标签、优先级 / 状态枚举、截止日期真实日历校验）；v1–v5 旧备份解析时回填空待办数组。分享包严格排除待办（导出 5 空数组、含待办的 share 包被拒、合并导入不触碰待办表）。
- **Home / AppRail 接入**：AppRail 增加待办入口（与主页平级，aria-current / is-active / Tooltip），HomePageShell 保留两套视图子树（非活跃页 hidden + inert），待办页懒挂载；导入 / DB 变更后联动失效待办 store。

### Fixed

- 删除任务后切到废纸篓视图看不到该待办（视图未随删除刷新）。
- 废纸篓行菜单原走误导的「删除」流，改为明确的「恢复 / 永久删除」。
- 恢复 / 永久删除失败路径补错与事务回滚（失败不污染状态）。

### Internal

- 产品规格 / 实施规格 / 2 个 ADR（Task 归属单一工作区、书签 Tag 与 Task Tag 保持独立）/ 产品模式研究文档。
- 全链路 TDD（1489 测试，含 db-migration-v7、4 个 service、TodoQueryService、备份 v6 校验、分享排除、useTodoData / useTodoView、TaskDetailPane autosave 草稿 gate、TodoPage stage7 集成、响应式、workspace 级联覆盖）。
- README / WHY / PRIVACY / TODOS / CONTEXT / DESIGN 同步待办功能文档覆盖。
- pre-landing review 修复 6 项：草稿响应式断点切换持久化、PRIORITY 标签 DRY、mutation 自广播双重加载、titleInput 字号对齐 token、移动端选中态 ::before 模式、pendingKeys 切换重置。

## [0.2.4.0] - 2026-07-31

### Added

- **标签会话冷恢复（持续保存 + 冷启动恢复）** —— 开启工作区标签隔离（close / hide-discard / hide）后，当前工作区的标签页会被持续保存到本机。即使不切换工作区直接关闭浏览器，下次冷启动也会在 Chrome 原生会话稳定后非破坏式恢复，不再依赖 Chrome 是否开启「继续浏览上次打开的网页」。此前关闭前未切换工作区则最新标签页丢失、且恢复完全交给 Chrome 原生机制的问题得以修复。

  - **持续保存**：运行期间持续维护当前工作区的最新标签快照，并单独记录关闭前的单窗口拓扑（当前工作区 + 仍以折叠组驻留的其他工作区）；标签增删、改 URL、移动、固定状态、入/离组等变化去抖落盘，陈旧异步写不覆盖最新快照。
  - **冷启动协调（非破坏式 multiset 匹配）**：等 Chrome 原生标签拓扑稳定后做多重集匹配——复用 Chrome 已恢复的标签页，只补齐缺失的数量，保留快照外的标签页，不接管、不移动、不关闭用户自建标签组；有意重复的 URL 保持重复（两个相同 URL 不被合并成一个）。仅查当前窗口，不用 `chrome.sessions` 作为真值（其最近关闭限制与持久归属不匹配）。
  - **按隔离模式恢复**：当前工作区恢复为散开标签页（保持已有切换模型）；关闭前仍驻留的其他工作区恢复为折叠的 Octane 标签组（hide / hide-discard）；close 模式仅恢复当前工作区，非活跃工作区保持关闭。旧版本无拓扑记录时保守迁移：只恢复合法的当前工作区。
  - **Home 保持激活 + 业务标签延迟加载**：恢复前先确保 Octane Home 激活，缺失标签以非激活方式创建（不抢焦点、不 discard），用户聚焦时才加载——避免启动时触发网络 / 内存 / 音频 / 登录风暴。冷启动不承诺任何模式的页面运行时状态。
  - **失败容错**：每个恢复项独立成败；失败项自动重试一次；仍失败的在 Home 给出一次性数量通知（不泄露 URL）与手动重试入口，失败项保留到恢复成功或后续显式归档建立新基线（不把部分失败静默转成数据丢失）。
  - **隐私边界**：标签会话、拓扑、恢复令牌与待恢复项仅存 `chrome.storage.local`，排除在备份 / 云同步（WebDAV / S3）/ 分享包之外；删除工作区同步清理其会话与拓扑引用；日志与反馈只报数量与工作区名，不含完整 URL。无新增 Chrome 权限（复用既有 `tabs` / `tabGroups` / `storage`）。
  - **幂等与一次性**：仅 `runtime.onStartup` 触发一次冷恢复，扩展安装 / 更新 / service worker 唤醒 / Home 重载 / 新建窗口都不再触发；恢复期间挂起自动保存，避免不完整中间态覆盖最后完整快照。
  - **作用域**：支持单个正常 Chrome 窗口的冷恢复；多窗口与隐身窗口冷恢复不在本期范围（多窗口时 fail-closed，保留原生标签状态不动）。

- **Sidebar「添加分类」入口上移**：原底部全宽「添加分类」按钮移到「分类」标题行右侧，改为与「常驻书签」一致的 shadcn ghost `Plus` 图标按钮（Tooltip + `aria-label="添加分类"` + 可见聚焦环）；工作区切换或分类重排期间禁用，防止建错工作区；空分类提示改为「点 + 添加分类」；底部「管理」「设置」保持原位，既有新建分类弹窗与流程不变。

### Internal

- 修复 WXT 导入 background 时 fake-browser 未实现 listener 导致的构建失败：仅跳过 fake-browser 特征错误，其他注册异常继续抛出。
- recovery 全链路 TDD：`sessionContinuity` 用 Map 驱动的 fake Chrome Adapter + 真实 `storage.local` 往返，承重用例复现「A 驻留 / B 新增 / 关浏览器 / 冷启动恢复」全序列；真机核验三轮修复——移除冷恢复 `discardTab` 改 `createTab({active:false})`（discard 未加载 tab 真机静默损坏）、大幅增加原生拓扑稳定等待（避与 Chrome session restore 竞态致 tab 被吞）、恢复顺序改为组在前散开在后并清理原生新标签页噪声。

## [0.2.3.1] - 2026-07-29

### Added

- **常驻书签管理弹窗**：常驻书签 chip 体积小，hover 出删除角标 + 拖拽手柄极易误触。将「删除 / 排序」收敛到独立管理弹窗——标题行「管理」文字按钮唤起模态 Dialog，内列全部常驻项（favicon + 名称 + × 删除，>1 项可拖拽排序）；chip 变纯点击打开，两个误触根源彻底消除。常驻区标题「常驻」→「常驻书签」；列数 = `min(数量, 4)`（≤4 铺满一行 / >4 固定 4 列）；sidebar 宽度 222px → 240px。

### Fixed

- **异步 Select 回显**：修复坚果云配置异步恢复后服务商不回显（显示「请选择」）+ 编辑书签弹窗分类切换工作区前回显成 ID。保持 Cloud Select 全生命周期受控、分类加载期间隐藏内部 categoryId，隔离分类 / Tag / 工作区切换的异步竞态。

### Internal

- 新增 `dev-prepare` 脚本（`timeout 10 wxt prepare`），规避 `wxt prepare` 挂起。
- 统一 CloudBackupSection / BookmarkOpsPanel 引号与 JSX 格式。

## [0.2.3.0] - 2026-07-26

### Added

- **标签（Tag）系统**：给书签打多个标签做横向归类，与分类互补（一个书签只属一个分类，但可挂多个标签）。
  - **录入**：主页新建 / 编辑书签、移动书签归属、Popup 快速保存均可录入标签（去重后最多 20 个，单个 ≤32 字符，不含空白）。
  - **展示与筛选**：主页书签卡展示标签；分类内可按标签多选筛选，并与全文搜索组合。
  - **筛选记忆范围**：标签筛选的记忆范围可在设置中心「书签」分区配置（仅当前分类 / 当前工作区 / 当前会话）。
  - **备份与分享兼容**：备份 / 分享包携带标签数据，旧版备份解析时回填空标签（向后兼容，不丢数据）。
- **CONTEXT.md 领域词汇表**：落地 Tag / Category / Bookmark / Browser tab / Pinned tab / Context 术语消歧，统一 issue / spec / 测试用词（Tag ≠ 标签页 ≠ 分类）。

### Changed

- **商店更新入口重构**：商店渠道（Chrome 商店 / Edge）检测到新版时，「关于」面板主操作改为「立即更新」（重载扩展即时生效），并常驻 `chrome://extensions` 兜底链接——不再跳转商店页（商店对已装扩展只显示「移除」，跳转无法完成更新且误导）。手动安装渠道（GitHub Releases）不受影响。
- **DB schema v5→v6**：Bookmark 加 `tags` 字段，历史书签在升级事务内回填空数组。
- **备份格式 v4→v5**：书签带 `tags`；v4 及以下旧备份解析时回填空标签。

### Internal

- 标签系统全链路 TDD（TagInput / TagFilter / ContentTagFilter 系列，覆盖筛选 / 记忆范围 / 拖拽共存 / 空状态 / 组合搜索）。
- 修正 Tag 相关测试违反 [测试规范](docs/standards/testing.md) 的两处存量；统一 `BookmarkService.order.test.ts` 引号为双引号。

## [0.2.2.0] - 2026-07-24

### Added

- **标签页打开位置**：新标签页统一在当前窗口最右侧打开；Cmd/Ctrl + 左键点击书签、标签或固定标签在后台打开新标签页。
- **工作区删除**：管理面板可删除工作区（二次确认；级联清理分类/书签/上下文/固定标签与会话，单事务原子、无残留）。
- **工作区拖拽排序**：管理面板工作区列表支持拖拽排序，拖拽约束在垂直轴。

### Changed

- 「打开的标签页」视图过滤 `chrome://` 等内部页（与浏览器 tab 栏可见一致）。
- README 定位同步为「固定首页标签（home tab）」（非 NewTab override，Ctrl+T 保留浏览器默认新标签页）。

### Fixed

- 管理弹窗拖拽工作区时 overlay 横向瞬移：shadcn Dialog 居中 transform 捕获了 `position:fixed` 基准，DragOverlay 改 portal 到 `document.body` 修复。
- 打开标签页失败（`chrome.tabs.create` reject）原先无反馈，现提示「打开失败」（与删除工作区一致）。
- hide 模式（折叠·保状态）切回工作区时其他工作区折叠标签组排到了当前标签之后：`chrome.tabs.ungroup` 解散组后 tab 停在历史位置（常紧贴固定标签），现把当前工作区普通标签移到所有折叠组之后（固定标签 → 折叠组 → 当前标签）。

### Internal

- agent issue 工作流配置（gh CLI + triage labels + 单上下文仓库 domain 指引）。

## [0.2.1.0] - 2026-07-23

### Added

- **hide 模式（折叠隔离）**：切换行为 2 档 → 4 档，加「折叠·省内存」（hide-discard）/「折叠·保状态」（hide）。离开工作区时 tab 不关、折叠为标签组（+ 可选 discard 释放内存），切回时解散组、tab 释放到标签栏顶层。
- **tabGroup 稳定标识**：组 title 拼 workspaceId 哈希（`工作区名 ·xxxxxxxx`），跨重启稳定、重名唯一；标识回找 + 兜底 restore 两路径容错。
- **undo 反向切换**：切换后可反向切回源工作区（组临时，切回即解散，无 generation 校验）。
- **deleteWorkspace 清孤儿 hide 组**（隐私：不留已删 ws 的 hide tab URL/组）。
- 新增 `tabGroups` 权限（折叠/解散/discard/group）。

### Changed

- **hide 切回语义**：切回工作区 = 解散组、tab 释放到顶层（组仅作切走态临时收纳），非展开。
- 切换结果 Toast：仅通知，去掉「切回」按钮。

### Fixed

- 组名缺工作区名（dispose 建组 title 硬编码空串 → fromName 由 store 派生传入）。
- undo 切换卡死（undo 不复用正向 onProgress，防 switching state 泄漏致按钮 disabled）。

## [0.2.0.0] - 2026-07-23

### Added

- **工作区标签隔离**（0.2.x 战略切入点）—— 切换工作区时自动隔离浏览器标签，解决 tab 随工作区切换线性膨胀（根因：原 `selectWorkspace` 只改选中不碰浏览器 tab）。
  - **切换编排（close-only + 会话追踪）**：离开工作区归档其标签（archive 存 `chrome.storage.local`）→ 关闭 content tab（dispose，保 home tab）→ 恢复目标工作区标签（restore，`active:false` 防抢焦点闪烁）→ 更新窗口绑定（windowId→workspaceId）。**archive 失败硬屏障**（绝不无归档关闭 tab，防丢数据）+ per-window 串行队列（防 A→B→C 并发覆盖）。
  - **可恢复性过滤**：排除内部页（`chrome://` / `edge://` / `about:` / `chrome-extension://`）+ `devtools:` / `file:`（不可恢复，切换时保留，避免关了恢复不了）。
  - **设置开关**：设置中心「工作区与标签」分区，RadioGroup「不隔离（默认）/ 自动关闭与恢复」；首次开启（off→close）本窗有 tab 时弹 AlertDialog 存量告知确认（炭灰主键不红，非危险删除）。
  - **切换反馈**：结果 Toast「已切换到「X」/ 已关闭 N / 切回「Y」」（action 切回 = undo 完整反转，非"撤销"）；切换中两层进度——立即（目标工作区项 Spinner + 所有切换入口禁用）/ >300ms（持久 loading Toast + Progress 进度条，订阅 store 自动随进度更新）。
  - **存储**：`chrome.storage.local` 分键（`tabSession.<wsId>` 会话 + `windowWorkspaceBinding.<winId>` 绑定 + `tabIsolationSetting` 开关），不进 backup/share（设备本地临时，隐私边界）。
  - 设计 rev5 三轮评审（office-hours + plan-eng-review 16 issues 全采纳 + plan-design-review），TDD 全程（集成测试端到端往返 + 承重用例）。

## [0.1.13.1] - 2026-07-22

### Added

- **关于与更新提示**：设置中心加「关于」分区——一眼看到当前版本号、分发渠道（Chrome 商店 / Edge / 手动安装）、作者与开源仓库链接；sidebar「Octane」旁常驻版本号，Chrome 检测到商店有新版时弹出小标记并按你的安装渠道引导更新（`onUpdateAvailable` 被动感知，零新增权限、零隐私增量）。渠道识别用 `chrome.runtime.id`（CWS 已上架 / Edge 待补 / 手动安装 fallback）。

## [0.1.13.0] - 2026-07-18

### Added

- **响应式移动端布局**：home 页全面适配移动端 / 窄屏——上下文面板抽屉化（ContextDrawer）、工作区切换应用栏（AppRail）、移动端触摸目标与字体 / 间距优化，小屏下也能顺畅管理书签。
  - 新增 `useMediaQuery` hook + 响应式 Drawer 原语，桌面 / 移动两套布局自动切换；移动端上下文编辑器文字尺寸加大。

### Changed

- **组件库迁移：Semi Design → shadcn/ui（Base UI）**：整个 UI 层从 Semi Design 迁移到 shadcn/ui（基于 Base UI 底座）+ 14 个图标 + Toast（sonner）。统一设计 token 体系，视觉一致性、渲染性能与可维护性全面提升。
  - 25 个 shadcn 原语接入（button / dialog / drawer / select / dropdown / popover / tabs / tooltip / accordion / alert-dialog / avatar / badge / card / checkbox / sheet / scroll-area / skeleton / switch / textarea / typography 等），可见控件统一为 shadcn 交互规范；残留 Semi 仅保留 Form（Content / BookmarkOpsPanel）与 Tree（SelectionTree）两处，待后续独立决策。
- **接入 Tailwind v4**：通过 `@tailwindcss/vite` 函数式配置接入，`DESIGN.md` 设计 token 桥接到 shadcn CSS 变量（含暗色），采用 base-vega 样式系（neutral oklch 颜色）。
- **home 页 UI 重构**：Sidebar（工作区 / 分类选择指示器、当前工作区身份强化）、BookmarkCard（密度与主操作语义）、ContextList / ContextEditor（对齐 home 布局）、SettingsModal（对齐 home 风格 + 两级导航）、TabList、PinnedArea、ManagePanel 等多处统一重设计。
- **主操作按钮重设计**：primary action 按钮改为 charcoal 风格，强化视觉层次与点击意图。
- **解锁流程统一**：home / sidepanel 解锁弹窗统一为共享 Dialog，sidepanel 空闲锁（grace 5min）+ 可配硬上限与 home 门联动。

### Fixed

- **加密弹窗提交防双触发**：修改主密码 / 解锁 / 重设时连按回车不再并发触发加密操作——此前连按可能导致部分加密笔记用新密钥重加密、而密码元数据仍指向旧密钥（永久无法解密、数据丢失）。修复后提交加 ref 防重入。
- **分享导入并发防护**：合并导入进行中无法再关闭弹窗重开触发重复合并（避免重复工作区 / 交错写入）。
- **云恢复并发防护**：恢复确认框在应用进行中无法关闭（避免中断失控）。
- **备份标签切换保留状态**：本地 / 云端 / 分享 tab 切换不再丢失未保存的云凭证（TabsContent 显式 keepMounted）。
- **失败反馈补全**：创建分类 / 删除分类 / 新建工作区失败时给出 Toast 错误提示（此前静默吞）；新增上下文按钮防双触发。
- 多项 UI 修复：sidebar 选择指示器 hover 遮挡、workspace tooltip 过时刷新、Tabs 嵌套 orientation 样式隔离、Select 下拉圆角与内边距对齐、字体 / 字重跨组件一致性、bookmark 卡片主操作命中区与长标题溢出、settings 两级导航层级等。

### 内部

- Semi→shadcn 迁移三绿（typecheck + 858 tests / 108 files 全过）；ship 前 Claude + codex 双模型 review，加密 / 备份并发 race 两模型独立确认并修复。
- 各 feature 均有独立 plan / spec（`docs/superpowers/`）。
- 已知债：键盘拖拽 a11y 绑定 V1.1 跨容器拖拽一起做。

## [0.1.12] - 2026-07-14

### Added

- **拖拽排序（全 4 层）**：工作区 / 分类 / 书签 / 常驻标签均可拖拽重排，顺序持久化到 IndexedDB，刷新 / 重启扩展不丢。
  - 数据层：`Bookmark` 加 `order` 字段（DB v4→v5 迁移按分类分组、组内 `createdAt ASC, id ASC` 回填）+ 4 个 reorder API（单事务 + 校验 + 广播）+ `createXxx` 统一 `maxOrder+1`（修删除留洞导致重复 order 的既有 bug）+ `moveBookmark` 跨分类重分配 order。
  - 备份/分享带排序：`BACKUP_VERSION` 3→4，旧版备份解析回填 order；分享导入 `reorderForImport`（工作区追加接收方末尾，分类/书签/常驻按父容器各自从 0 起保组内相对序）。
  - UI 4 层：dnd-kit（已是 semi-ui 传递依赖，无新依赖）；**grip 手柄为唯一拖拽触发器**（整卡点击跳转/切换/打开不破坏）；DragOverlay 按面明度描边（浅色面炭灰 / 深色面浅描边）+ portal body + z-index 1005；placeholder 虚线占位 + 让位 + DragOverlay 跟随指示落点；拖拽失败回弹动画 + Toast；搜索态 / 空 / 单元素禁用拖拽；首启 coachmark；`prefers-reduced-motion` 支持。
- **Favicon 第三方高清异步升级**：书签与常驻标签图标改为「本地立即显示 + 第三方异步升级」——先渲染浏览器本地图标（已打开 Tab 的 `favIconUrl` / Chrome `_favicon` / 首字母），后台抓取第三方高清候选（Icon Horse + 同首字母 `.invalid` 探针防占位图误判），质量验证通过后热替换并持久缓存。
  - 隐私边界：内网 URL（localhost / 私有 IP 段 / `.local`）不请求第三方，不泄露内网 hostname；不新增任何 host permission，继续以普通 CORS 为能力边界。
  - 缓存卫生：默认图 / 坏图 / 非图片 / 低于质量阈值的结果不再永久污染缓存；SVG 规范化为 64×64 PNG；过期缓存 stale-while-revalidate（旧图继续显示、后台重验）；旧版本无元数据缓存升级后清空。
  - 并发与回退：同 hostname 多组件挂载合并为单组后台请求（in-flight 去重）；PinnedArea 图片加载失败依次回退 `_favicon`、首字母，不再破图。

### Changed

- **类型层**：`Bookmark.order` + `BACKUP_VERSION=4`（`ACCEPTED=[1,2,3,4]`）。
- **store**：4 个 `reorderXxx` action（乐观重排 + 失败回滚，`allBookmarks` 不动）+ `moveBookmark` 切换 service 重分配 order。
- **设计 token**：补 `--shadow-soft` / `--shadow-elevated` / `--neutral` / `--neutral-rgb` 进 DESIGN.md schema。
- **FaviconService 重构**：来源优先级与显示速度分离（本地来源负责立即可用，第三方负责最终高清）；新增 `isPrivateFaviconTarget` 内网判定纯函数；`useFavicon(url, runtimeFavIconUrl)` 接收已打开 Tab 的 `favIconUrl`，书签 / 常驻标签即时反映 Tab 图标变化；移除源站 `/favicon.ico` 与 DuckDuckGo fetch（CORS 不可用）。

### 内部

- 全链路顺序确定性闭合：拖动 → 刷新 → 重启扩展 → 备份恢复 → 分享导入，顺序始终确定。
- eng review + design review（3.5→9/10，16 决策）+ final broad review 全 CLEAR；outside voice 抓 3 个 P1 bug（moveBookmark 加 order 后冲突、分享导入重复 order、createXxx append 留洞）。
- 全量 96 files / 732 tests 通过 + typecheck 双绿；真机 QA 6 项全过。
- 已知债（V1.1）：键盘拖拽 + announcement 中文化 + 触屏 grip 44px（见 TODOS.md），跨容器拖拽。

## [0.1.11.3] - 2026-07-10

### Added

- **部分导出/导入（分享包）**：可选取工作区或分类打包成分享包 JSON 文件，发给同事;对方导入即合并到他的书签库，**不覆盖**现有数据。
  - 导出分享包 Modal：SelectionTree 勾选工作区/分类 + 上下文二选一 checkbox（不勾=仅结构分享给他人;勾=含加密笔记的全拷贝，适合自己跨设备迁移）。
  - 导入分享包 Modal：接收方预览（数量 +「不覆盖」安全提示）+ 勾选 + 后台单事务合并导入 + salt 冲突提示（「X 条加密笔记因本机加密设置不同未导入」）。
  - kind 双向防护：分享包走备份恢复入口、备份包走分享导入入口，均被拒绝（防误操作覆盖/合并错乱）。
- **useShare 状态机**：分享导出/导入状态集中到 zustand store（与 useBackup 模式一致），两个 Modal 消费 store、移除 local state。
- **隐私政策**：新增第 8 节「数据导出与分享包」，披露分享包数据内容（书签明文 / 上下文二选一）与传输责任。

### Changed

- **类型层 v3**：`BackupFile.kind`（backup/share 区分全量备份 vs 分享包）+ `BACKUP_VERSION=3`。
- **数据层**：`mergeImportRaw` 单事务合并导入（纯 put 不 clear，原子提交，失败整体回滚）。
- **服务层纯函数**：ID 重映射（5 Map + 双 FK + pinnedTab 主键）、同名后缀冲突、死密文过滤（salt 冲突时过滤加密 context 防永久占位）、冗余字段预修正。

### 内部

- 灾备回归测试网先行（锁定全量备份 round-trip 逐表一致，含加密 contexts/pinnedTabs/cryptoMetadata），保护灾备管道。
- 全量 87 files / 664 tests 通过 + typecheck 双绿;真机 e2e 6 场景全过（含 salt 过滤、kind 双向拒绝、useShare 重构不破坏）。

## [0.1.11.2] - 2026-07-08

### Added

- **隐私政策**：新增 `docs/PRIVACY.md`，完整披露扩展的数据处理方式——本地存储位置、加密机制、云同步、网站图标获取、权限使用、留存与删除。用户可随时查阅扩展如何处理自己的数据，满足 Chrome Web Store 上架要求。

### Changed

- **商店描述合规化**：manifest description 去掉「最方便」等绝对化用语（违反 Chrome Web Store 夸大声明政策），改为准确凸显核心差异化——「不止存网址——给书签加上下文笔记，侧栏随当前网页自动联动；本地加密，自有云同步」。

### 内部

- Chrome Web Store 上架准备版本。纯文档与配置字符串变更，零运行时代码改动。test 588/588 通过。
- 经 adversarial review（Claude subagent + Codex + 代码验证三方一致）修正隐私政策初版：删除「云备份密文」虚假声明（`buildBackupBlob` 实为明文 JSON，存于用户自有云存储）、点名披露 favicon 第三方服务（icon.horse / DuckDuckGo）、密钥存储措辞准确化（`chrome.storage.session` 会话存储）。

## [0.1.11.1] - 2026-07-07

### Changed

- **home 页目录归位与公用代码抽离**：纠正历史命名债务 —— `src/newtab/` 业务代码归位到 `src/entrypoints/home/`（与 popup/sidepanel 结构统一），4 个跨 entrypoint 共用成员（UnlockModal / BookmarkFaviconPreview / IconPicker / useFavicon）抽到顶层公用区（`src/components` 与新建 `src/hooks`）。`src/shared/components/IconPicker` 并入 `src/components`，统一公用组件区。消灭全部 60 处 `@/newtab` import 与 newtab 注释残留（保留 `chrome://newtab` 字面量与「放弃 newtab override」历史 narrative）。

- **常驻标签 chip 删除角标视觉优化**：放大到 18×18，默认中性深色半透明（dark 加白边定义边缘），hover 删除按钮变红；解决原 14×14 红底白叉「小红疮」问题。

### 内部

- 零运行时行为变更（纯目录 / import / 注释迁移）。test 588/588，typecheck 0 error，build 产物 home.html / popup.html / sidepanel.html 齐全（WXT 未误判 `entrypoints/home/` 内文件为 entrypoint）。
- 删除 PinnedArea 重复 interface 声明（baseline 遗留）。
- 设计文档：`docs/superpowers/specs/2026-07-06-home-newtab-rename-design.md`；实现计划：`docs/superpowers/plans/2026-07-06-home-newtab-rename.md`。

## [0.1.11.0] - 2026-07-06

### Added

- **Per-Workspace 常驻标签（Pinned Tabs）**：每个工作区有了自己的「常驻标签区」，挂在 sidebar 分类列表上方。放跨分类、高频触达的工具入口（ChatGPT、Gemini、公司文档等），切换分类时常驻区不动，切换工作区联动显示。上限 8 个（2 行 × 4 列），满了禁用 + Toast。
- **两个创建入口**：① 常驻区「+」按钮弹 Modal 填 URL+名称（favicon 自动抓取预览）；② Side Panel 顶栏 Pin 图标按钮——有匹配书签时在 StickyHeader 添加按钮旁，无匹配时在「在 Octane 管理」旁，一键常驻当前 tab。
- **Pin 当前 Tab 的智能工作区选择**：Side Panel 点 Pin 时按当前 hostname 命中的工作区分支处理——命中 1 个直接 pin、命中多个弹选择器、未命中弹全工作区选择器。

### Changed

- **DB schema v3→v4**：新增独立 `pinnedTabs` store（per-workspace，与书签完全解耦，无 faviconUrl/sourceBookmarkId 字段）。migration 抽离为纯函数 `runUpgrade(db, oldVersion, newVersion)` 便于单测，v3→v4 升级零数据丢失（既有 6 表数据完整保留），v1→v4 跨版本路径同样覆盖。
- **备份格式 v1→v2（向后兼容）**：`BACKUP_VERSION` 升 2，新增 `ACCEPTED_BACKUP_VERSIONS=[1,2]`。v1 旧备份可读（缺 pinnedTabs 字段时保留现有常驻标签，不清空）；v2 新备份含 pinnedTabs，旧版读 v2 会被拒并提示升级。
- **删除工作区级联清常驻标签**：`cascadeDeleteWorkspace` 现包含 pinnedTabs 删除 + 跨 context 广播，删工作区不留孤儿常驻标签。
- **sidebar 分类列表重样式**：选中分类从 20% 绿底 tint 改为 3px 绿左竖条 + 极轻中性底，hover 统一中性微亮（守绿色预算——sidebar 唯一绿焦点是选中竖条）。

### Security

- **常驻标签 URL scheme 校验**：service 层入库前强制 `new URL()` + 仅 http/https，阻止 `javascript:`/`data:` 等危险 scheme 落库被 `window.open` / favicon 抓取消费。

### 内部

- 跨 context 实时同步：newtab 订阅 `DB_NAME` BroadcastChannel，sidepanel 创建/删除常驻标签后 newtab 常驻区即时刷新（顺手为 bookmarks/workspaces/categories 补同订阅，还架构债）。
- `loadPinnedTabs` 加请求序列号 guard，快速切工作区时旧响应不覆盖最新切片。
- 3 波 review（588 测试绿）：data-migration / testing / maintainability / security / design / 对抗 6 类 specialist 全过。
- 设计文档（权威）：`~/.gstack/projects/octane/vicohu-chore-0.1.10.1-design-20260705-223311.md`。

## [0.1.10.1] - 2026-07-04

### Added

- **favicon 本地缓存**：书签 favicon 改为本地 IndexedDB 缓存（按 hostname 去重，`favicons` 表 DB v3），关网与重复打开时秒级显示，不再每次打开都向网络请求。
- **编辑书签页 favicon 预览 + 刷新**：编辑/新建书签时 URL 输入框旁实时显示 favicon 图标，边上刷新按钮可强制重抓——站点更换图标后无需等待，手动点一下即更新。
- **清空 favicon 缓存**：系统设置 → 数据备份和同步新增「清空 favicon 缓存」入口，一键清空本地缓存，所有书签图标在下次访问时重新抓取。

### Changed

- **favicon 抓取链避开 Google**：改用浏览器内置 `_favicon` 缓存 → DuckDuckGo → 源站三源回退，完全不再请求 `google.com/s2/favicons`。国内网络下书签图标现在能正常显示（原先被墙全部回退到首字母占位）。sidepanel 顶栏的当前页 favicon 同步迁移到新链路。
- **工作区选择器横向布局**：newtab 工作区选择器改为横向排列，新建按钮改为 icon-only。
- **favicon 改用 icon.horse 高清源**：抓取链首源从浏览器 `_favicon`（32px）改为 icon.horse（返回站点最大可用 icon），retina 屏显示更清晰；`_favicon` 仍作渲染占位。

### Fixed

- **打开 newtab 的卡顿**：移除加载书签列表时对每条书签串行回写 favicon 的「自愈」循环（N 条书签会触发 N 次写库），100 条书签的 newtab 打开不再有额外写盘开销。
- **部分书签图标卡在首字母**：后台抓取成功的 favicon 曾被早先加载失败的 error 态遮盖（先显示占位 → 加载失败置 error → 后台抓取成功切 blob，但 error 未重置，blob 被遮盖成首字母）。现 `useFavicon` src 变化时重置 error 态，后台抓到即正确显示，无需手动刷新。
- **个别站点（如 platform.deepseek.com）favicon 抓不到**：icon.horse 对这类站返回 SVG，而扩展 `<img>` 渲染 SVG blob 不可靠会失败。修复：抓取链跳过 SVG blob 试下一源，并恢复 `_favicon` 同源兜底（浏览器缓存的 PNG/ICO）——用户访问过的站点能从浏览器缓存拿到图标。

### 内部

- `getFaviconUrl`（旧的远程 URL 生成函数）标记 `@deprecated`，已无生产调用方。
- favicon 本地缓存系统设计文档：`docs/superpowers/specs/2026-07-04-favicon-local-cache-design.md`。

## [0.1.10.0] - 2026-07-03

### Changed

- **云存储统一 S3 协议**：用 `aws4fetch`（~3KB SigV4 签名器）+ 原生 `fetch` 替换原 `ali-oss` + `cos-js-sdk-v5` 两套 SDK，枚举锁阿里云/腾讯云（endpoint 由 preset+region 推导，vhost 风格）。签名走 service=s3 + `x-amz-content-sha256: UNSIGNED-PAYLOAD`（大文件不在主线程算 hash）。移除两套重型 SDK，bundle 净瘦身、无 Node polyfill。原 `OssProvider`/`CosProvider` 与 `ali-oss`/`cos-js-sdk-v5`/`@types/ali-oss` 依赖整体删除。
- **主机权限收窄为编译期固定**：枚举锁 provider 后所有云 origin 已知且固定，删除原计划的运行时主机权限申请整套机制，回退 `host_permissions` 三固定域（`*.aliyuncs.com` / `*.myqcloud.com` / `dav.jianguoyun.com`）。
- **云备份设置 UI 重写**：`CloudBackupSection` Tab 列表改从注册表动态生成（去硬编码 `['oss','cos']`）；新增 preset 下拉渲染（S3 服务商/坚果云），region 占位按 s3Preset 联动；`handleSave` 从 `configFields` 通用收集（不再硬编码 5 字段）；连接/上传/恢复错误文案透传 provider 消息（桶不存在/凭证错区分）。
- **`CloudStorageConfig` schema 重构**：字段改可选 + 按 provider 按需填，新增 `s3Preset`/`webdavPreset`/`username`/`password`；新增 `getRequired(cfg, keys)` helper（必填缺失明确抛错，替代静默空串）。

### Added

- **WebDAV 兼容（坚果云）**：新增 `WebdavProvider`（原生 `fetch` + Basic Auth），枚举锁首支持坚果云（`dav.jianguoyun.com/dav/`，账号邮箱 + 应用密码），preset 下拉结构为后续扩展其他 WebDAV 保留。备份落 `dav/octane/octane-backup.json`，MKCOL 幂等建目录。
- **S3/WebDAV/坚果云 e2e 前置 spike 工具**：`scripts/spike-s3.mjs`（S3_PRESET=aliyun|tencent 验证 aws4fetch 直连两家 vhost 端点）、`scripts/spike-jianguoyun.mjs`（坚果云 WebDAV PROPFIND/MKCOL/PUT/GET 链路）。Node 跑验网络/签名/协议，e2e 前置。
- 单测：`S3Provider`（25 例，SigV4 结构断言）、`WebdavProvider`（12 例）、`getRequired`（4 例）；`CloudBackupSection` 测试迁 `userEvent`、补 preset 下拉/通用收集/Toast 透传断言。

### Fixed

- **保存+刷新后云配置不回填**（e2e 发现）：`CloudBackupSection` 表单挂载时未从 `getCloudConfig` 回填已存凭证（加密配置可读、测试连接成功，但 UI 空）；解锁后按 tab 回填 `configFields`，仅在该 tab 无本地输入时回填避免覆盖编辑。对 S3/WebDAV 两 tab 均生效。

### 备注

- 旧版 `oss`/`cos` 配置不自动迁移到新 `s3`/`webdav`（凭证加密分键、endpoint 推断不可靠）；升级后需在 preset 下拉重配一次。

## [0.1.9.0] - 2026-07-03

### Changed

- **测试设计规范落地**：建立 `docs/standards/testing.md`（Testing Trophy + Don't Mock What You Don't Own），重写 4 个手写整体 mock `@douyinfe/semi-ui` 的测试文件为真实渲染 Semi + 仅 partial mock Toast，消除「测试假过」风险。`SidePanelUnlockModal` 补 catch 分支用例；mutation 验证（surface + 分支反转）两个都被测试抓住。
- **测试基建补全**：`tests/setup.ts` 加 jest-dom + cleanup + ResizeObserver/IntersectionObserver polyfill；装 `@testing-library/user-event`；`tsconfig.test.json`（关 noUnusedLocals）+ `typecheck` script；`src/types/globals.d.ts` 桥接 chrome 全局。
- **ESLint flat config**（testing-library + vitest 插件，高冲突规则 warn 不 error，存量渐进）+ **husky gate**（pre-commit=lint / pre-push=typecheck+test）。
- **包管理器统一 pnpm**：`packageManager: pnpm@10.11.0`，删 `package-lock.json`，README/husky/CLAUDE/规范 命令迁移。

### Fixed

- **Semi barrel 经 lottie-web 在 jsdom 崩**：`@douyinfe/semi-ui` barrel 静态 import lottie-web，jsdom 无 canvas 模块评估期崩；用 `vitest.config.ts` 的 `resolve.alias` 全局指向 stub（实测 setup.ts `vi.mock` 无效）。
- **清理 70 个历史类型债**：装 `@types/chrome` + `globals.d.ts` 桥接、TS6 `ArrayBuffer` 标注、`noUncheckedIndexedAccess` 守卫；`typecheck` 从无到有且双 tsconfig 全绿。

### Added

- `tests/spike-semi-jsdom.test.tsx` 永久 smoke test（Semi/jsdom 升级预警）。
- `CLAUDE.md` 加测试规范节，AI session 强制遵循。
- `docs/plans/2026-07-03-testing-standard-rollout.md`（autoplan 四轮双模型 review 的落地计划与评审报告）。

## [0.1.8.0] - 2026-07-02

### Added

- **书签上下文加密分层解锁**：home 与 side panel 解锁状态物理隔离——home 解锁不再联动 side panel 自动解锁，堵住「进 home 输一次密码 → side panel 所有加密上下文全开、永不超时」的安全漏洞。新增 `UnlockSession` service 按 surface（home/sidepanel）独立管理解锁标记。
- **side panel 空闲时长锁 + 硬上限（TTL）**：side panel 失焦超 grace（默认 5min）自动锁回（短暂切窗不打扰），解锁后满 hardCap（默认 30min）必锁（防一直盯着永不锁）。免 `chrome.alarms` 权限，用 `visibilitychange` + `setInterval`（仅在 side panel 常驻页面注册，避开 MV3 service worker 休眠）。
- **TTL 用户可配**：设置中心「主密码 → 加密上下文自动锁定」按秒配置 grace（1–3600s）/ hardCap（30–86400s），即时生效。
- **side panel 解锁交互（上下文级粒度）**：加密上下文未解锁时单独渲染可点击锁占位（明文上下文始终可见），点击/键盘 Enter 触发 sidepanel 专属解锁弹窗，每次走完整 PBKDF2 + verifier（防偷看，不复用 home 已派生 key）。
- **home lockSession 连带锁 side panel**：home 主动锁定清共享派生密钥时，side panel 解密能力一并失效。
- 解锁并发幂等（多个书签同时触发解锁只派生一次）、解锁前置条件引导（未设密码/旧版数据 Toast 引导去 home）。

### Fixed

- **home 解锁泄露 side panel 密文**（自查回归）：上下文级粒度初版去掉 isUnlocked gate 后 `getContexts` 直接用共享 key 解密，home 解锁导致 side panel 密文泄露；改为未解锁走 `getContextsRaw`（永不解密）。
- **side panel 失焦/聚焦闪烁**：`hiddenAt` 拆到独立 `octane-unlock-visibility-sidepanel` key，`markHidden`/`markVisible` 不再触发 `useEncryptedContexts` 重渲染。
- **加密创建绕过 side panel gate**（pre-landing review P1）：`InlineContextEditor` 加密 Switch 改读 sidepanel surface 标记（非共享 key），home 解锁后未解锁 side panel 不能再创建加密上下文。
- **hardCap 短值形同虚设**（pre-landing review P1）：hardCap 下限对齐 30s tick 间隔，避免 hardCap<30s 因 tick 触发不及时失效。
- **解锁弹窗横向溢出 + 按钮贴底**：宽度 `calc(100vw - 32px)` 自适应 side panel 窄视口，按钮移入 Modal footer。

## [0.1.7.1] - 2026-07-01

### Added

- **书签移动工作区/分类**：编辑书签弹窗新增「归属位置」级联选择（先选目标工作区、再选该工作区下分类），可把书签重新归到任意工作区/分类；改名/URL/描述可同时修改。换工作区异步加载目标分类（loading 态、防残留），目标工作区无分类时禁用保存并提示，防孤儿书签。
- **书签删除**：书签卡操作区新增删除按钮（Popconfirm 二次确认），文案按上下文计数分支显示；级联删除其下所有上下文。
- **工作区/分类选中态持久化**：切换工作区/分类后记忆，重开 newtab 自动恢复（工作区全局记忆 + 分类 per-workspace 记忆）。

### Fixed

- **React 19 下 Semi Toast/Modal/Notification 静态方法失效**（项目级遗留 bug）：React 19 移除了 `react-dom` 的 `createRoot` 导出，导致 Toast.success 等静态方法无法自建 portal、静默不显示（控制台报 `createRoot is not available`）。三入口（newtab/popup/sidepanel）注入 `@douyinfe/semi-ui/react19-adapter` 修复，此前所有 Toast 静态调用（备份/云配置/删除等）一并恢复。
- **`useBookmarks` 双切片同步遗漏**（历史 bug）：`deleteBookmark`、`refreshBookmark` 此前只同步当前分类切片（`bookmarks`），漏同步跨分类去重切片（`allBookmarks`），导致删除/编辑后「打开的标签页」视图跨分类去重用到陈旧数据。新增独立 `moveBookmark` action 按移动方向（跨工作区 / 同工作区跨分类）正确同步双切片。
- **移动书签 + 改名组合时 name 陈旧**：移动后切片持旧数据，补充 `refreshBookmark` 重读 DB 最新，避免 `allBookmarks` 的 name/url 陈旧。
- **删除书签后 Toast 不显示**：Popconfirm `onConfirm` 此前返回 Promise 触发 Semi 异步 loading 模式遮挡 Toast，改 body block 不返回 Promise。

## [0.1.7.0] - 2026-06-30

### Added

- **Side Panel 来源辨识**：同 hostname 跨多工作区/分类命中时，按工作区段 → 分类段 → 书签卡分组渲染，零点击可辨来源（此前同 host 多书签 header 几乎相同，分不清属哪个工作区/分类）。`groupBookmarksByWorkspace` 纯函数按 `Workspace.order → Category.order → Bookmark.createdAt` 排序，孤儿引用归入「未知」段。
- **Side Panel 折叠收纳**：≥2 个工作区命中时包成 Semi Collapse（默认 ≤6 全展开 / >6 仅展开命中最多者；单工作区免 Collapse）。展开态按工作区记忆，刷新/编辑后不跳段。
- **Side Panel 就地创建上下文**：每个书签 header 「+」内联展开编辑器（标题 + Markdown 正文 + 加密 Switch），免去跳 newtab 往返。加密走 `isUnlocked()` gate（未解锁 Toast 提示、输入保留）；idle/saving/saved/error 四态，防双击重复创建；创建后新卡经既有 `BroadcastChannel` 闭环即时出现。
- 书签卡 header 增加分类 chip（来源辨识常驻）。

### Fixed

- **未加密上下文创建后不出现**（预存 bug）：`useEncryptedContexts` 依赖数组缺 `contextCount`，创建未加密上下文时 effect 不重跑、新卡不渲染。现已加入依赖，就地创建闭环生效。

### Changed

- Side Panel 顶栏布局紧凑化：工作区段头去自身 padding（依赖 Collapse 内边距），修内容垂直未居中 + 省空间。

## [0.1.6.0] - 2026-06-29

### Added

- **home 页「打开的标签页」视图**：Content 工具栏加卡片式 Tabs（书签 / 标签页），默认书签（100% 向后兼容）；标签页视图列出当前窗口所有打开的 tab（紧凑列表，顺序与浏览器 tab 栏一致），点击直达对应 tab，可从 tab 一键保存为书签到当前分类
- **tab↔书签联动（护城河漏斗）**：tab 列表带「已收藏」角标（跨分类去重判定）；保存 tab 时带分类选择器（默认当前，防存错桶），保存成功后引导添加上下文笔记（save→context 漏斗，把 tab 视图变成引流进 Octane 加密上下文护城河的入口）
- **跨分类去重数据源**：`useBookmarks` 新增 `allBookmarks` slice（`loadAllByWorkspace`），TabList 跨分类去重不再因仅加载当前分类而静默失效

### Changed

- **`useOpenTabs` 数据源改按浏览器位置（index）排序**：tab 列表与浏览器 tab 栏顺序一致，修复「多个相同 tab 点击跳转随机」（原按 `lastAccessed` 排序，聚焦会刷新其值致列表重排）；`lastAccessed` 降级为字段，书签点击跳转改用新增的 `pickMostRecentMatchingTab` 显式取最近活跃
- **`useOpenTabs` 默认过滤浏览器内部页**：`chrome://` `edge://` `about:` `chrome-extension://` 不进列表；新增 `title` / `favIconUrl` / `pinned` / `index` 字段投影（为 0.2.x 会话保存做数据前置）

### Fixed

- **`focusTab` stale tabId**：tab 在列表渲染与点击跳转之间被关闭时不再产生未捕获的 promise rejection，改用 url 回退 `window.open`

## [0.1.5.1] - 2026-06-29

### Fixed

- **书签备注清空不生效**：编辑书签弹窗清空「描述」字段后保存，备注仍显示旧值——Semi Form 清空字段提交值为 `undefined`，原代码误用 `??` 回退原值。改为允许清空为空串
- **本机/内网地址 favicon 失败**：`localhost`、IP（`127.0.0.1`、`192.168.x`、`10.x` 等）、`*.local` 不再走 Google Favicon API（其无法索引这些地址必然返回占位图），改为回退源站 `${origin}/favicon.ico`（如 `http://localhost:8648/favicon.ico`），加载失败仍由 UI 层回退书签首字母；已存在的旧内网书签在打开对应分类时自动收敛到新策略

## [0.1.5.0] - 2026-06-28

### Added

- **系统设置中心**：Sidebar「设置」入口改为弹出 Semi Modal 统一设置中心，左侧分类（快捷键 / 数据备份和同步 / 主密码）右侧详情，收纳原本散落的设置项
- **全局快捷键**：`Alt+Shift+H` 打开 Octane 首页、`Alt+Shift+S` 打开侧边栏（浏览器所有标签页生效）；按键可在 `chrome://extensions/shortcuts` 自定义
- **快捷键设置页**：只读展示当前绑定 + 跳转浏览器快捷键设置页（Chrome 不允许扩展运行时改键）
- **分类删除二次确认**：删除分类改为弹窗二次确认，明确提示将级联删除该分类下所有书签及其上下文且不可恢复，需输入完整短语「我确认删除{分类名} 分类」才解锁删除按钮，防止误触清空数据

### Fixed

- **UnlockModal 层级**：解锁/重设主密码弹窗 z-index 提升至 1100，嵌套在设置 Modal 内触发时正确置顶（原 1000 与 Semi Modal 同层被压下）

## [0.1.4.4] - 2026-06-27

### Added

- **`octane-release` 发版 skill**：项目无 CI release pipeline，新增 `.claude/skills/octane-release/` 手动发版流程——打包 chrome MV3 扩展（`.output/octane-<version>-chrome.zip`）并发布到 GitHub Release，附该版本 CHANGELOG 说明

### Changed

- **依赖 patch 升级**：`vite` 8.0.16 → 8.1.0、`wxt` 0.20.26 → 0.20.27

### Fixed

- **`wxt build` 完成后进程挂起不退出**：Vite 8 的 worker pool（MessagePort）在 build 完成后不会关闭，导致 `wxt build` 产物落盘后进程一直挂着（CI / 脚本化构建卡死）。新增 `wxt.config.ts` 的 `build:done` hook，在所有产物写入 `.output/chrome-mv3/` 后 `process.exit(0)`；`wxt zip` 内部也会先 build，通过 `process.argv` 检测放行以免打断后续打包

## [0.1.4.3] - 2026-06-23

### Added

- **NewTab 书签「已打开」状态标识与一键跳转**：BookmarkCard 左侧竖线标识当前窗口已打开的书签站点；点击已打开书签直接聚焦对应 Tab（取最近活跃），未打开则新建标签
  - 新增 `src/shared/tabs/matchUrl.ts`（URL 规范化与匹配）、`useOpenTabs` hook（监听当前窗口 tab、按最近活跃降序）、`focusTab`（聚焦指定 tab）
  - Phase 3：跳转时竖线脉冲动效，强化「即将聚焦该 Tab」的视觉反馈
  - BookmarkCard 新增上下文徽章

### Changed

- **品牌视觉升级**：Sidebar logo 改用 `icon-128.png`（替换渐变字母占位）；扩展图标资产升级为更高清版本（带圆角，icon-128 由 307B 提升至 13KB）

### Fixed

- **书签竖线在 tab 页内导航后失配**：原 host+pathname 精确匹配导致书签打开后导航到子路径（如 `vicohu.com` → `/archives/hello-halo`）时竖线消失。改为段边界前缀匹配（host 相等 + tab 路径等于书签路径或在其整段之下），导航子路径后竖线仍亮，同时消除 `/blog` 误匹配 `/blogger` 的隐患

## [0.1.4.2] - 2026-06-22

### Changed

- **NewTab 改为 pinned logo tab（放弃 `chrome_url_overrides.newtab`）**：参考 Workona，改为在 tab 栏最左常驻一个 pinned home tab 作为书签主页入口，不再劫持每个新标签页
  - 入口改名 `src/entrypoints/newtab/` → `home/`（wxt Unlisted Page，移除 `chrome_url_overrides`），Ctrl+T 恢复 Chrome 默认新标签页
  - pinned tab Chrome 原生无关闭按钮（仅 Ctrl+W 可关），favicon 显示 Octane logo
  - 新增 `src/shared/tabs/focusOrCreateHomeTab.ts`：当前窗口已有 pinned home tab 则聚焦，否则创建（sidepanel「在 Octane 管理」、popup「打开书签主页」、background 事件共用去重唤起）
  - background `onInstalled` / `onStartup` / `windows.onCreated` 保证每窗口常驻；尊重用户意图不做 `onRemoved` 强制重建
  - 与 Side Panel 互补：Side Panel 给当前页上下文，logo tab 给全局书签管理

### Fixed

- `home/index.html` 补 favicon `<link>`（pinned tab 图标显示）

### Known Issues

- popup 不可达（`openPanelOnActionClick:true` 覆盖 `default_popup`，左击只开 Side Panel）——独立 issue #13 跟进；不影响 logo tab 功能（唤起靠 pinned tab + Side Panel）

## [0.1.4.1] - 2026-06-20

### Changed

- **newtab 展示组件迁移 Semi Design**：书签卡片（`Card` + 操作 `Button`）、骨架屏（`Skeleton`）、上下文列表（`List` + `Popconfirm`）、侧边栏设置菜单（`Dropdown`）与分类列表（`List`）统一改用 Semi 组件，提升视觉一致性与无障碍
  - 书签卡片 favicon 加载失败回退首字母占位
  - 侧边栏分类 active 态用 Semi primary-light，空分类显示提示
  - Dropdown/Popconfirm 弹层锚定 sidebar 容器，防止跳出暗色区变亮
- 侧边栏视觉统一 Semi dark 主题色（`--sidebar-*` 引用 Semi token，定义在 `.semi-always-dark` 作用域——Semi 语义 token 声明在 body 而非 :root，作用域错位会致背景透明白）

### Fixed

- 主密码弹窗「解锁/设置」按钮整体右偏 12px（Semi Modal footer 默认给按钮 `margin-left:12px`，单个 block 按钮清零复位）
- 书签卡片 hover 效果不自然（去掉自定义位移，回归 Semi Card 标准阴影）

## [0.1.3.5] - 2026-06-18

### Added

- **数据可移植性（P2/P3）云存储备份**：阿里云 OSS / 腾讯云 COS 手动上传与覆盖恢复
  - 策略模式架构（`CloudStorageProvider` 接口 + OSS/COS 实现 + 注册表），便于扩展新服务商
  - 凭证经主密码 AES-GCM 加密，按 provider 分键存 `chrome.storage.local`（用前需解锁主密码）
  - 配置 UI：双 Tab（OSS/COS）+ 连通性测试 + 清除配置 + 上次备份时间
  - 上传 = 轻提示（非破坏性）；从云恢复 = 破坏性强确认（Modal + Checkbox + danger）
  - 从云恢复复用 P1 导入事务（`parseBackupFile` + `octane:apply-import` 覆盖事务）
  - 备份对象 key 固定 `octane/backup/octane-backup.json`（覆盖式单文件）
  - wxt `host_permissions` 放行 `*.aliyuncs.com` / `*.myqcloud.com`
  - 用户侧配置指南 `docs/cloud-backup-setup.md`（桶 CORS + 最小权限子账号）
  - newtab「设置」前置选项入口：设置主密码 / 数据备份和同步（内联菜单，主密码项随状态自适应：设置/解锁/锁定）

### Fixed

- 修复主密码首次设置入口缺失：`UnlockModal` 原仅在「已设密码但未解锁」时显示，导致首次使用无从设置主密码（加密笔记与云备份均不可达）。改为可手动触发，并接入 newtab/popup 两入口
- popup 接入主密码解锁流程（挂载 `UnlockModal` + `checkStatus`）

### Changed

- 导出与云上传共用 `buildBackupBlob`；上传为轻提示（反转伞形 spec Open Question #4，仅恢复需强确认）

## [0.1.3.4] - 2026-06-17

### Added

- **数据可移植性（P1）**：本地全量数据导入导出（覆盖式），支持书签/分类/工作区/上下文/加密数据完整迁移
  - 导出：5 表存储态 JSON（contexts 密文不解密）；50MB 文件阈值；schema/version/字段级/cryptoMetadata 一致性校验
  - 导入：background service worker 执行覆盖式单事务（4 表 clear+put，cryptoMetadata 条件 put）→ 重算冗余字段 → lock session → 广播
  - 加密数据密文迁移：导出 salt + 密文，导入方用相同主密码即可解密，文件不含密钥/明文
  - UI：newtab Sidebar「设置」入口（SideSheet）显示本地备份区；破坏性导入三重确认（Modal + Checkbox + danger 按钮）
  - newtab 订阅 `octane-import` 广播事件，导入后整体 reload

### Fixed

- 修复 v0.1.3.3 `openPanelOnActionClick` 后 popup 失去左击入口：newtab Sidebar 新增设置入口（SideSheet）补备份可达性
- 修复导入覆盖确认 Modal 按钮紧贴下沿（确认按钮移至 footer prop）
- 修复 MV3 service worker 唤醒时序致导入 `sendMessage` "Receiving end does not exist"（onMessage listener 顶层注册）
- 修复 newtab 自备份自恢复时书签列表陈旧（import 后兜底 loadBookmarks）
- 修复 `applyImport` 中 syncContextMeta 失败致 session 半死态（非致命 + lock 必执行）

## [0.1.3.3] - 2026-06-16

### Added

- **Side Panel（chrome.sidePanel）**：在任意 http(s) 页面左击扩展图标直达侧边栏，按当前页 hostname 联动展示匹配书签及其上下文
  - 四状态编排：加载中 / 页面不支持联动（非 http）/ 无匹配书签 / 匹配列表（按书签分组）
  - `useHostBookmarks` 全局 hostname 严格匹配（跨所有 workspace，www.google.com ≠ google.com）
  - `useCurrentTabContext` 监听活动标签 + 导航完成，快速切标签时丢弃过期结果
  - 加密上下文按解锁状态 gate 解密渲染（错误密码不泄露明文）
  - **BroadcastChannel 跨上下文同步**：在 NewTab 改动书签或上下文后，Side Panel 自动刷新匹配结果（数据库写入单一收口广播）
  - ContextCard 支持 Markdown 预览（marked + DOMPurify 净化）
- Background service worker：`setPanelBehavior({ openPanelOnActionClick: true })`，左击图标直达 Side Panel（不再先开 Popup）

### Fixed

- 修复 Side Panel 在 `BroadcastChannel` 不可用的环境下崩溃的问题（监听加 null 守卫）

### Changed

- 本版本专注 Chrome，暂不做 Firefox `sidebar_action` 适配

## [0.1.3.2] - 2026-06-14

### Added

- **工具栏 Popup「添加书签」**：在任何网页点击工具栏图标即可一键收藏当前页 —— Popup 作为「采集面」补齐 NewTab「管理面」的缺口
  - 自动抓取当前页 URL 与标题（均可编辑），选择工作区与分类（联动），可选描述
  - 重复 URL 检测：同一工作区同一分类下已存在相同 URL 时提示，可「仍然保存」（允许同一工作区不同分类重复）
  - 记忆上次工作区与分类，下次打开默认选中
  - 保存成功后短暂反馈并自动关闭 Popup（适配 Chrome Popup 失焦即关约束）

### Changed

- **Popup 重构为 Hub 架构**：从「打开即书签表单」改为「首页 Hub + 子页面」，为后续多功能扩展（笔记/搜索/工作区）打基础
  - 首页：用户卡（头像 + 名称/邮箱 + 右上角账户下拉）+ 功能列表，主操作「保存当前页面」在首行视觉强调（indigo 左边框 + 浅底）
  - 子页面：保存书签（原表单逻辑迁入，行为不变）、设置（占位，等账户/偏好系统接入）
  - 子页面通用返回头（SubPageHeader），轻量视图路由（useState，不引入 router）
  - guest 态预留：useUser 占位 hook 返回 null，UI 降级为品牌名 + 登录引导，未来接入鉴权只改 hook

## [0.1.3.1] - 2026-06-12

### Changed

- **笔记系统重构为 1:N 上下文模型**：一个书签可拥有多个上下文条目（Note → Context），支持独立标题、类型标记
- `NoteService` → `ContextService`：新建 CRUD + `syncContextMeta` 冗余字段同步
- IndexedDB schema 升级 v1→v2：`notes` store → `contexts` store（新主键 `id` + `by-bookmarkId` 索引），级联删除适配 1:N
- `Bookmark` 冗余字段 `hasNote`/`isNoteEncrypted` → `contextCount`/`hasEncryptedContext`
- 新增 `ContextList` 组件（列表视图 + 编辑视图切换、loading/error/empty 状态、Popconfirm 删除确认）
- 新增 `ContextEditor` 组件（标题编辑、加密切换、自动保存 debounce）
- `BookmarkCard` 预览逻辑改为 `contextPreview`，`useBookmarks` 批量加载上下文预览
- 添加/编辑书签 Modal 改用 Semi 内置 footer，按钮间距与新建工作区一致

### Removed

- 删除 `NoteService.ts`、`NoteEditor` 组件

## [0.1.3.0] - 2026-06-12

### Changed

- 书签卡片点击行为变更：点击卡片主体现在在新标签页打开书签 URL（原行为为打开笔记编辑器）
- 卡片右侧新增操作按钮区：左侧按钮打开笔记编辑器，右侧按钮打开书签信息编辑弹窗
- 书签信息编辑弹窗支持修改 URL、名称、描述

## [0.1.2.0] - 2026-06-11

### Changed

- Sidebar 升级为暗色主题（Semi Design `semi-always-dark`），品牌标识使用渐变 Logo + 品牌色
- 6 个组件的 40+ 处 inline style 迁移到 CSS modules，提升样式可维护性
- 建立全局设计 Token 体系（slate 色板、indigo 品牌色、统一圆角/阴影/过渡动画）
- BookmarkCard 的 favicon fallback 改为品牌色渐变背景 + 白色首字母
- 卡片网格改为响应式布局，适配不同屏幕宽度
- Sidebar 分类项的删除图标改为 hover 才显示，减少视觉噪音
- skeleton 加载动画添加 `prefers-reduced-motion` 无障碍保护

### Fixed

- NoteEditor SideSheet 首次点击书签不弹出（改为始终挂载）

### Added

- 添加 ui-ux-pro-max skill 用于 AI 辅助 UI 设计决策
- 添加 CodeGraph MCP 配置用于代码图谱索引

## [0.1.1] - 2026-06-11

### Changed

- 迁移构建框架从原生 Vite + Chrome Extension MV3 到 WXT，一键支持 Chrome / Firefox / Edge 多浏览器开发
- 入口文件移至 WXT 标准目录 `src/entrypoints/newtab/`，业务代码（services/store/components）保持不变
- vitest 配置切换到 `WxtVitest()` 插件，自动处理路径别名和浏览器 API polyfill
- tsconfig.json 继承 `.wxt/tsconfig.json`，由 WXT 管理 TypeScript 编译配置

### Removed

- 移除 `vite.config.ts`（构建配置由 `wxt.config.ts` 接管）
- 移除 `public/manifest.json`（manifest 由 WXT 从 `wxt.config.ts` 生成）
- 移除根目录 `index.html`（入口移至 `src/entrypoints/newtab/index.html`）
- 移除 `src/vite-env.d.ts`（类型声明由 WXT 自动生成）

## [0.1.0] - 2026-06-11

### Added

**项目初始化**

- 初始化项目骨架（Vite + React 19 + TypeScript 6 + Chrome Extension MV3）
- 添加 Prettier、.gitignore、MCP 配置

**基础设施层（P1）**

- 添加数据模型类型定义（Workspace, Category, Bookmark, Note, CryptoMetadata）
- 实现 IndexedDB 封装层：连接管理（单例模式）、5 张表、索引、级联删除（Workspace→Category→Bookmark→Note）、配额监控
- 实现 CryptoService：PBKDF2 密钥派生（600K 迭代）、AES-GCM-256 加密/解密、chrome.storage.session 会话密钥管理、主密码设置/解锁/修改

**Service 层**

- WorkspaceService：工作区 CRUD + 级联删除
- CategoryService：分类 CRUD + 级联删除
- BookmarkService：书签 CRUD + Google Favicon API
- NoteService：笔记 CRUD，自动处理加密/解密，对业务层只暴露明文接口
- Markdown 渲染工具：marked + DOMPurify 安全过滤

**Store 层（Zustand）**

- useWorkspace：工作区/分类状态管理
- useBookmarks：书签列表、CRUD、Favicon 自动补充
- useCrypto：加密状态（是否设置密码、是否解锁）
- useSearch：搜索查询状态

**UI 层（Semi Design）**

- Sidebar：工作区选择器 + 分类列表 + 创建/删除操作
- Content：搜索栏 + 三列卡片网格 + 添加书签弹窗 + 空状态
- BookmarkCard：Favicon + 名称 + URL + 描述 + 加密锁图标
- NoteEditor：侧滑面板、Markdown 编辑/预览切换、加密开关、自动保存
- UnlockModal：主密码设置/解锁弹窗
- EmptyState：统一空状态组件

**测试**

- IndexedDB CRUD + 级联删除测试（fake-indexeddb）
- CryptoService 加密/解密往返测试
- Service 层集成测试
- Markdown 渲染工具测试

**其他**

- 添加扩展图标资源（16/48/128px + SVG）
- vite.config.ts 配置 `base: './'` 相对路径
- 添加开发文档（P1 基础设施计划、P2 UI 组件计划）
