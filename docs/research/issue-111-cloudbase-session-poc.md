# #111 · MV3 一次性登录交接与单端撤销实测

> 本页保留 18 时段的 v1 结果与当时的复测步骤。后续改用 v2 设备登记，最新状态见[兼容性与中断恢复复验](issue-111-cloudbase-recovery.md)。

2027-01-02，北京时间。基线 `6bfcb9f` · [PRD](https://github.com/VicoHu/Octane/issues/111) · [验收标准](../superpowers/plans/2026-12-31-cloudbase-sync-poc.md) · [直连对照](issue-111-cloudbase-mv3-auth.md) · [前轮云函数入口](issue-111-cloudbase-bff-probe.md)

**结论为 No-Go，暂停 P1。** 两个真实 Chrome 配置已通过本机 HTTPS 入口完成合成登录、各两轮刷新、重启和同账号单条书签传输。A 退出后旧 JWT 仍通过身份探针，旧设备却不能再读写试验书签，B 可以继续。这个结果支持继续评估轻量 BFF。当前没有必须自建整套账号服务的证据。

**未过门槛。** 本次只允许无邮箱合成账号、固定的示例 URL 和独立控制器预置的设备摘要。只验证传输、身份和设备隔离。真实邮箱资格、自动签发数据库绑定、托管会话与故障恢复均未验收。Chrome 116 无法满足现行存储要求。未开放产品业务，未修改发行包。

## 1. 身份与交接

- 官方 [Auth v3 凭证](https://docs.cloudbase.net/authentication-v3/credential)、[网页登录](https://docs.cloudbase.net/api-reference/webv3/authentication#todefaultloginpage)及[令牌接口](https://docs.cloudbase.net/http-api/auth/auth-grant-token)没有给出本环境托管邮箱登录向公开扩展投递单次码、再凭 S256 兑换的完整约定。T1 发现文档仍列 `authorization_code`、`s256`、`plain`，授权地址的主机比 issuer 多三个下划线，认证方法只列两种 client secret 方式。默认 SERVICE 客户端没有登记回调。未猜改地址、创建 OAuth 客户端或向扩展提供密钥。沿用原生直连 403 证据，未重复提交直连登录。
- 本次使用 [Octane 自有交易](../../backend/cloudbase/session-poc/exchange.mts)。扩展后台生成随机 state、verifier 和 [S256 挑战](https://www.rfc-editor.org/rfc/rfc7636)，精确绑定扩展来源、设备、回调和交易。调用 [launchWebAuthFlow](https://developer.chrome.com/docs/extensions/reference/api/identity)，交易号仅在首方页片段中短暂出现，页面立即移除。120 秒内只接受对应的 Secure、HttpOnly、SameSite=Strict 主机 Cookie。回调只含 code 和 state，码在 30 秒或原交易到期时失效，取较早者。请求通过 HTTP 来源和字段检查后，单进程进入兑换逻辑，先销毁短码再核验，失败也不可重用。
- [首方页面](../../backend/cloudbase/session-poc/login.js)用官方 Web SDK 直发用户名和密码至 T1。只把上游会话和 SDK 设备标识经同源 HTTPS 交给[独立服务进程](../../backend/cloudbase/session-poc/server.mts)。服务没有 CLI 或数据库管理凭据。限路径、来源、请求大小、媒体类型和字段，拒收 accountId 与任意 URL。页面禁用内联脚本、外嵌、缓存和来源泄漏。长期凭据不进 URL、回调或试验输出。
- [服务端](../../backend/cloudbase/session-poc/cloud.mts)固定签发方和 JWKS，验证 RS256、kid、iss、aud、sub、exp、nbf、authenticated 角色、本轮名单和[在线主体](https://docs.cloudbase.net/http-api/auth/auth-token-introspect)。交接时先轮换一次。后续每次业务请求重新验签并在线核验，失败即拒绝。上游会话和设备证明仅驻进程内存。后台只持有不透明会话、设备号和确认标记。登录与同步授权分离。
- [真实 PG 试验入口](../../backend/cloudbase/migrations/20270102103201_octane_session_trial.sql)只准普通用户调用固定的 `security invoker` RPC。设备表 RLS 同时核对 `auth.uid()`、角色、请求头中的设备及服务端随机证明的 SHA-256。书签表另限本人和存在可见设备。[行策略模式](https://docs.cloudbase.net/storage/pg/rls-patterns)和[授权模型](https://docs.cloudbase.net/database/postgresql/authorization-model)为设计依据。按设备加事务锁后复查，撤销删除绑定。普通用户不能登记设备或读证明摘要，未用 service_role。BFF 只把摘要、合成主体及设备号交给独立试验控制器预置，不向客户端提供证明。

## 2. 真实浏览器与上海 T1

同一 Windows 主机。使用全新配置，禁用浏览器同步。首方页和服务只监听本机回环，独立配置只信任本次临时证书的 SPKI。浏览器到 T1 的 Auth 和服务到 T1 的 Auth、PG 都是真实请求，未设置 Origin 或改变全局安全策略。前轮 V2 只测了空探针，本轮未把会话发送至云函数。

| 时间 | 实测观察 |
| --- | --- |
| 约 18:38 | Chrome 单次登录成功后停止，未授权，业务请求 0 次 |
| 18:47:44–18:47:56 | 单端读空、写入、读回、撤销和旧令牌对照 |
| 18:48:36–18:49:00，18:58:30–18:58:54 | 两轮双端。Chrome for Testing 159.0.8154.112 的独立 A、B 登录相同主体 X，第三个配置登录 Y。A 写入，B 读到同一合成书签。A、B 各主动刷新一次，均完全退出浏览器并复用原配置重启，各再次刷新并读回。两轮各有四次成功主动轮换，另计每次登录交接的初次轮换 |
| 18:49:40–18:49:53，18:59:32–18:59:45 | Edge 159.0.4402.78 单配置完成登录、刷新、确认、写入、读回、退出及旧令牌对照。Chrome 159 对只登记 Edge 的本机入口发起交易，收到 403。Chrome 116.0.5845.96 的 `chrome.storage.local.setAccessLevel` 为 undefined，本机拒绝登录，入口请求 0 次 |

Chrome 和 Edge 各自的末轮均复测短码重放 403、重复登录本地拒绝 409、相邻并发的两个刷新命令只向上游轮换一次。正常调用在确认前由后台挡住读写，业务出站 0 次。**独立反例**在预置摘要后刻意向 BFF 提交未确认的合成读写，两项均为 403，没有到达 PG。正常流量和反例分开统计。

| 末轮的实际请求 | 结果及解释 |
| --- | --- |
| X 的普通 JWT，无 BFF 设备头 | 固定 RPC 读、写均 400，未满足调用契约 |
| Y 登录自己的设备并确认 | 读到空值。Y 的 JWT 配合 X 的真实设备号和证明，读、写均 403 |
| A 退出，重放原 BFF 会话 | 读、写、刷新均 403 |
| 退出前的 A JWT，直接访问 T1 | 在线检查 401，[只读身份探针](../../backend/cloudbase/migrations/20261231210730_octane_identity_evidence.sql) 200 且仍识别主体。即使附带 A 的原设备号和原证明，试验 RPC 读、写均 403 |
| 直接访问试验书签表 | 使用对应 schema 的 GET、POST 均为 406。仅说明 REST 未暴露该 schema，不能单独证明 RLS |
| A 退出后再用 B | B 读取同一书签成功，重复写同一固定值成功，最后单独退出。未测试不同内容更新或冲突 |

后端进程内的测试观察器只为拒绝对照保留本次的旧凭据，结果仅输出路径、状态和布尔值。固定 URL 为 `https://example.invalid/octane-p0`，每个合成主体最多一条，重复插入不变更。读写通过真实用户网关。不能据此证明任意数据同步、密文传输或离线队列已接通。

### 邮箱资格仍受阻

[Auth v3 用户存储说明](https://docs.cloudbase.net/authentication-v3/user-storage)列出的用户主键类型与 T1 实物不一致。实测 `auth.users.id` 为 bigint，`sub` 为 varchar，`email_verified` 为 boolean。按 id 查找合成主体的控制器首次失败，改按本次合成 sub 精确筛选后，只读邮箱是否存在和是否验证两个布尔值，均为 false。普通 authenticated 角色无权读取该验证列。[前轮 SDK](issue-111-cloudbase-bff-probe.md)在无邮箱时仍返回确认时间，`auth.email()` 只给邮箱值。

未发送邮件，未使用个人邮箱或 v4 字段。尚无同账号验码前后从 false 变为 true 的正对照。合成名单只放行独立的固定试验，不能充当邮箱授权。下一步需获准使用可收验证码的专用测试邮箱，确认 T1 的验证通道和最小权限取证方式。只在隔离环境验证注册、登录、过期验证码、找回、改密及换绑后的资格变化。对同一主体分别检查验证前拒绝、验证后允许、失效后再次拒绝。实现不了就继续停止。

## 3. 如何复测与判读

1. 从仓库根目录运行 `pnpm exec vitest run backend/cloudbase/session-poc`。覆盖错误来源、回调、设备、Cookie、篡改、错误 verifier、过期、重放及并发兑换，另测签名与声明、在线主体、刷新失败、重复登录、退出中途的延迟请求。网络与浏览器 API 为本机替身，回环 HTTP 测试调用真实请求处理器，TLS 由上面的浏览器场景验证。
2. 已有离线镜像时运行 `powershell.exe -NoProfile -File backend/cloudbase/session-poc/db/test.ps1`。在断网 PostgreSQL 18.7 内执行真实迁移、普通角色及模拟请求上下文的[权限与并发测试](../../backend/cloudbase/session-poc/db/test.sql)。撤销方必须观察到自己阻塞旧写入才能提交，旧写入须返回 42501。去掉阻塞或改变预期状态码，两个负对照都失败。这个并发结果只适用于本机 PG。
3. 真实复测先核对隔离目标、额度、授权与对象缺席，使用审阅过的临时迁移对。历史版本已执行的环境须分配新版本，不能改写历史。仅创建随机 `octp0` 加 16 位小写十六进制后缀的普通合成账号。用 [manifest 公钥](https://developer.chrome.com/docs/extensions/reference/manifest/key)固定独立[实验目录](../../backend/cloudbase/session-poc/extension)的 Chrome ID，本轮从公开 CRX3 头校验公钥与发行 ID，未使用私钥。Edge 不注入 key。分别核对 runtime.id、实际 Origin 和 getRedirectURL('octane')。
4. 在隔离目录安装 `@cloudbase/js-sdk@3.13.0` 和 esbuild 0.27.7，按 browser、IIFE、Chrome 116 目标打包 login.js。define 只注入 ENV_ID、PUBLIC_KEY（Publishable Key）及 CALLBACK。以 Node 24 独立进程构造 `cloudApi(env, accounts)`，将返回的适配器连同临时 TLS、精确扩展来源、T1 HTTPS 网关、打包脚本和绑定回调交给 `trialServer`。只监听 127.0.0.1:8080。每个进程只登记一个扩展来源。仅临时控制器可以调用管理 CLI，不把管理权限交给服务。
5. 在新配置的 MV3 后台依次调用 `octaneTrial` 的 status、login、refresh、confirm、read、write、revoke 命令。按上表穿插 B、Y 和两端重启。登录后由独立控制器核对本次合成主体、设备 UUID 和 64 位十六进制摘要，再把三项一次性写入临时设备表。服务本身不能新增设备。原始令牌、证明和证书不得落入日志、源码或产物。此仓库只保留服务、扩展、迁移与测试，不包含环境管理脚本或账号材料。
6. 异常时停止读写，逐一清除本次账号，确认临时表没有其他数据后执行[定向回滚](../../backend/cloudbase/migrations/20270102103202_remove_octane_session_trial.sql)。回查云端对象、路由、认证方式和账单。不得在生产环境重放。

| 末轮产物 | 来源与 SHA-256 |
| --- | --- |
| Chrome manifest | `chrome-extension://odelppbgchjofnnncknfnbapghggihlj` · `694e361805ebbff27ae72787eea7fdb90e6fc11d2425512120db20377e98e8be` |
| Edge manifest | `chrome-extension://jcloffaaacpdjhlbnpbeacgfopjflajo` · `825ce96a35970188b083d1b2fd74c3291f2077a94cec2ed58efeedc92f5dc5eb` |
| 两份 worker.js | `e7b29ad4c4dac27df80aa95b7c514d3b9e25f1adcc40f561eb9aca2a15a18341` |

上述摘要对应实测提交 `5f4afe7`。manifest 在注入公开参数后用 JSON.stringify 序列化为单行，末尾无换行。worker 按该次提交的 Git 原始 LF 字节计算，避免 Windows 签出换行转换影响复核。实际回调均为 `https://<实际 ID>.chromiumapp.org/octane`。这是以发行 ID 运行的独立 Chrome 解包实验和单独的 Edge 解包实验。没有验证商店安装包、产品 WXT 构建或两台物理机器。

### 回滚后的本机修订

实测提交的扩展在刷新失败后仍显示已登录，且在两条并发刷新命令间查询状态会轮换两次。后续仅用[本机后台回归](../../backend/cloudbase/session-poc/__tests__/worker.test.ts)确认刷新被拒或响应丢失后清除本机凭据及确认标记，返回需要重登，允许重新发起交易。同一后台内穿插状态查询的刷新已合并。另覆盖错误回调、确认前读写零出站及[撤销各阶段失败](../../backend/cloudbase/session-poc/__tests__/sessions.test.ts)。这些修订未经新一轮 T1 实测。

**恢复仍受阻。** 如果服务已经激活设备，但扩展丢失兑换响应或保存失败，服务端可能留下客户端无法主动退出的活跃会话。刷新失败或离线退出也可能留下旧数据库绑定。原设备再次登录可能在激活或登记时失败。本机清除凭据不代表远程已撤销。下一轮必须用同一设备复验丢失应答、清理旧绑定、重新登记和新会话互斥。正式的多实例交易、会话存储与失败补偿仍需设计和验证。

## 4. 回滚与成本

- 本轮建立 9 个临时账号，逐个按 UID 回读均为 0 条。回滚前设备绑定 0 条，试验书签表内有 5 条合成书签，非试验样本 0 条。远程插件缺少回滚二次确认能力，改用 CloudBase CLI 3.11.1。预检仅有一项待执行，校验文件摘要后执行。远端回读确认 schema 和试验 RPC 不存在、原只读探针仍在。保留 `20270102103201`、`20270102103202` 两条迁移历史。三个默认域、两条既有路由及网关开关与原值一致，云函数 0 个，用户名密码开启，邮箱、匿名和手机登录关闭。
- 本轮开始及清理后，已报均为 **301.63 / 40,000 点**（0.75%），其中 PG 299.25、云函数 1.83、网关 0.55。未采购、未创建新计费服务。上轮结束为 228.49 点，本轮没有新建云函数。[计量延迟](https://cloud.tencent.com/document/product/876/127357)可达两天，差额不能归因于单次试验。尚无本轮独立应付金额。
- 继续采用[月度成本模型](issue-111-cloudbase-mv3-auth.md)的每日 48 个 PG 活跃窗口、V2 默认规格累计 120 实例小时。每个业务请求另计一次在线检查，按[网关 API](https://docs.cloudbase.net/changelog/announcement/http-gateway-traffic-billing)或认证计数两种假设分别增加 50 或 500 点/万次。未计托管密钥、会话存储、域名、额外公网回源及运维。

| 月业务请求 | 直连参照，未打通 | V2 加在线检查 | 相对 40,000 点 |
| --- | ---: | ---: | --- |
| 1 万 | 21,449.45 | 34,729.45–35,179.45 | 86.82%–87.95%，已过 70% 预警线，距离 90% 停止线仅余 820.55–1,270.55 点 |
| 10 万 | 29,445.50 | 43,445.50–47,945.50 | 108.61%–119.86%，已过 90% 停止线，禁止扩大试用 |

## 5. 复测出口

| 用例 | 状态 | 仍需证明 |
| --- | --- | --- |
| V01、V02 | 受阻 | Chrome 116 受限存储、真实邮箱、托管会话，以及两台独立测试机或虚拟机的稳定版 Chrome 同包验收。Edge 另缺增量和重启抽测。此次只测有效期内主动刷新。未测过期重登、服务进程丢失、多实例原子消费和持久化恢复 |
| V03、V04 | 受阻 | 固定样本只验登录与确认分离。已有库预览及默认智能合并、切号与待传队列仍须接入实测 |
| V05 | 受阻 | 确认状态仅由扩展和服务执行，数据库验证设备证明。尚缺自动绑定、权威邮箱授权、撤销失败后的远程状态收敛、完整 OPA／GRANT／RLS 和关联对象权限矩阵。成功退出才有本轮旧证明拒绝结论 |
| V06、V08 | 受阻 | 保留[前轮本机事务与密文证据](../superpowers/plans/2026-12-31-cloudbase-sync-run.md)，未验跨实体事务、冲突与端到端密文 |
| V07、V09、V10、V12 | 未执行 | 未扩至游标、离线恢复、调度、性能、升级与注销 |
| V11 | 受阻 | 需分项账单、正式托管时长和容量测量 |

下一轮优先补邮箱真值对照和自动绑定，复验与上游会话挂钩的撤销、刷新失败和恢复。仍然禁止扩大生产权限、使用管理身份替代用户或在未获授权时实施完整独立后端。
