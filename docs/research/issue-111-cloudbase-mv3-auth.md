# #111 · Chrome 扩展直连 CloudBase 的可行性与备选方案

> 2027-01-02 更新见[轻量 BFF 分段验证](issue-111-cloudbase-bff-probe.md)。独立路由的来源对照已完成，且已回收。下文保留 1 月 1 日的直连证据和当时的方案、预算假设。

2027-01-01（UTC+8） · [PRD](https://github.com/VicoHu/Octane/issues/111) · [规格 §5–6](../superpowers/specs/2026-12-31-cloudbase-sync-spec.md) · [验证计划 V01、V02、V05、V11](../superpowers/plans/2026-12-31-cloudbase-sync-poc.md) · [前轮报告](../superpowers/plans/2026-12-31-cloudbase-sync-run.md) · 开发基线 `41fab59`

**阶段判断为 No-Go。** 当前 Auth v3 与 PostgreSQL 环境中，未找到官方明确支持、又能在现有安全边界内完成登录、刷新及 RPC 的 Chrome MV3 直连方式。同一测试环境、账号、SDK 和浏览器下，网页能完整登录，扩展后台首个请求就被拒。建议先让供应商确认正式支持范围。如果必须增加受控入口，先验证入口本身和官方一次性授权交换，两项都通过才值得继续。下文是待审方案，未部署后端、修改网关或进入 P1。

## 1. 两个错误发生在何处

| 现象 | 可以确认的事实 | 尚不能推出的结论 |
| --- | --- | --- |
| 现行网关 `GATEWAY` 返回 403 | 后台已取得精确主机权限，网络中实际带有自身 `chrome-extension://` 来源。空参数、普通账号、直接 HTTP、模块化 SDK 在登录路径均遇到空正文 403。刷新和 PG 入口的无凭据对照也被拒。网页能到参数或身份检查层 | 来源相关限制是首要解释。响应无细分错误，日志服务未启用，不能断言某条 OPA、CORS 规则或账号策略就是唯一根因。未实测商店版 |
| 地域入口 `CLOUD_API` 返回 HTTP 200 | [前轮两次登录未建立会话](../superpowers/plans/2026-12-31-cloudbase-sync-run.md)，复测响应为 `SDK_UPGRADE_REQUIRED`，未收到访问或刷新凭据。[v3 迁移指南](https://docs.cloudbase.net/api-reference/webv3/migration)明确认证改走 `{env}.api.tcloudbasegateway.com`。[错误码说明](https://docs.cloudbase.net/error-code/SDK_UPGRADE_REQUIRED)将此码与 PG 环境的旧调用方式关联 | 不能据 HTTP 成功码判定登录成功，或断言本地必须换更高版本。不要把地域入口作为自动回退 |

**版本核对。** npm 正式版和本地包均为 `@cloudbase/js-sdk@3.13.0`。[官方发布包](https://registry.npmjs.org/@cloudbase/js-sdk/3.13.0)的 `app/dist/index.esm.js` 及 `dist/index.esm.js` 内注册的版本字符串是 3.12.1。没有证据证明这处差异导致地域入口报错。[3.13.0 更新说明](https://docs.cloudbase.net/api-reference/webv3/changelog)未列扩展鉴权修复。[v4 目前为测试版](https://docs.cloudbase.net/changelog/updates/js-sdk-v4-beta)，认证改用 GoTrue，接口不兼容。未迁移认证架构，未改写 SDK 版本。

## 2. 在同一测试环境复测

远程 CloudBase 插件只绑定已授权的上海测试环境 T1。用 `queryEnv` 核对 PostgreSQL、个人版、函数后端 `cbf`、安全域名和用量，用 `queryAppAuth` 核对用户名密码开启、邮箱和匿名登录关闭、并发上限 2。CLI 仅负责临时账号准备和清理及取得客户端公开参数。网关总开关的 `EnableAuth=false` 不能代表平台内置 Auth 或 PG 路由的权限。本轮 `queryGateway` 可见的存储路由不包含这些认证路径。未改白名单、CSP、认证配置或日志开关，未使用生产环境或真实邮箱。

### 2.1 无账号对照

在同一 Windows 11 主机、Chrome for Testing 159.0.8154.112、独立临时配置里，解包前轮提示修订版。浏览器原生对话框只允许 T1 的 API 网关。Playwright 只为两个本机导航返回空白 HTML，不代理云请求。浏览器原生 fetch 提交空 JSON 对象，配随机设备标识，不带 Cookie、Key、令牌或账号。没有注入 Origin。每格 1 次，自动重试 0 次。网页使用浏览器网络事件与页面结果交叉核对，扩展后台三次均核对了实际来源。

| POST 到 T1 主网关 | 本机网页 8080 | 本机网页 8081 | MV3 后台 |
| --- | --- | --- | --- |
| `/auth/v1/signin` | 400 `invalid_argument` | 同左 | 403 空正文 |
| `/auth/v1/token` | 400 `invalid_argument` | 同左 | 403 空正文 |
| `/v1/rdb/rest/rpc/octane_p0_access_v1` | 401 `MISSING_CREDENTIALS` | 同左 | 403 空正文 |

插件列出 15 个安全域名，其中有 `localhost:8080`，未单列 `localhost:8081`。两端口在上述三条路径上都收到匹配来源的响应头。[官方说明](https://docs.cloudbase.net/service/safety-domain)列有本机默认来源，不能把 8081 当成稳定的拒绝对照或据此推断任意域名可用。另向上海地域入口发两个空登录请求，浏览器网络层各为 200、没有允许来源头，网页读取均失败，无法据此判定响应体的业务错误码。

### 2.2 相同 SDK、同一临时账号的成对测试

前轮 SDK 适配器只实现 POST。复核[官方 SDK](https://registry.npmjs.org/@cloudbase/js-sdk/3.13.0)中 `auth/src/index.ts` 和 `oauth/src/auth/apis.ts` 的源码映射，确认登录后还会获取当前用户。漏掉 GET 会使成功登录的对照出现误判，无法解释首个 POST 的 403。本轮仅在临时脚本补齐 GET，网站与后台运行同一份打包脚本。

1. 分模块导入 `@cloudbase/js-sdk/app` 和 `@cloudbase/js-sdk/auth`。使用[官方适配器接口](https://docs.cloudbase.net/api-reference/webv3/quick-start/adapter/)和纯内存存储。用 esbuild 0.27.7 按浏览器 IIFE、Chrome 116 目标生成脚本，追加至独立实验包后台，同时注入本机空白对照页。保留原生请求来源，禁用重定向和 Cookie，不依赖远程代码。
2. 用 T1 的公开参数、上海地域、`endPointMode=GATEWAY` 初始化。两端先确认空会话，再用同一随机普通外部账号调用 [signInWithPassword](https://docs.cloudbase.net/api-reference/webv3/authentication#signinwithpassword)。先在 `http://localhost:8080` 上验证完整流程，再从扩展后台登录。设备标识独立。每轮使用新账号，结束后只清理该账号。
3. 第一轮网页登录、用户读取、刷新均为 200。无参退出会走另一撤销路径，被本地固定路径限制拦截，没有向云端发出退出请求。第二轮用 `signOut({})` 明确选择[当前设备退出](https://docs.cloudbase.net/http-api/auth/auth-sign-out)，并复核本地会话。两轮扩展均在登录处停止，自动重试 0 次。

| 第二轮接口 | 网页 | 同账号 MV3 后台 |
| --- | --- | --- |
| `POST /auth/v1/signin` | 200，登录后取得会话 | 403 空正文，无会话 |
| `GET /auth/v1/user/me` | 200 | 登录已失败，未执行 |
| `POST /auth/v1/token` | 200，SDK 返回刷新后的会话 | 未执行 |
| `POST /auth/v1/user/signout` | 200，客户端会话已清空 | 未执行 |

各轮包摘要为当次 ZIP 的 SHA-256，ID 对应解包目录，均在同一隔离测试环境执行。未记录原始请求、账号、凭据、响应正文或 HAR。

| 时间 | 扩展 ID | ZIP 字节及摘要 |
| --- | --- | --- |
| 05:55:39–05:55:44 | `lepbfpnpcdjiibcggjlagabpmedmmgdh` | 724,853 · `38e4526aed87472e682bd0ce1bacc916235410c7e98d3d2bf8ce10f57c79f021` |
| 05:57:01–05:57:10 | `emonmefeomekkjkknfagacbndoaedjpe` | 837,392 · `96eb8dd87df21ffb771589a70c823874c11ddfb6a52fc7de3f3f1f598eb35544` |
| 05:57:59–05:58:08 | `ijhigdcklkehlpdhakpllnohjgbiamph` | 837,424 · `c89eae32488d52530ce489b8a7c884eb80f44d0788d6a1a5e644f674e9e196f2` |

两轮合成账号清理后复核为 0，已移除临时浏览器配置和对照包。未验证历史令牌即时失效。以上是单机诊断，不计入双端和业务同步样本。

## 3. 直连选项逐项判断

| 选项 | 官方依据与本轮判断 |
| --- | --- |
| 添加扩展 ID 或自定义协议 | [安全域名格式](https://docs.cloudbase.net/cli-v1/http-gateway/gateway/cors/add)只允许主机及可选端口，不接受协议和路径。前轮把裸解包 ID 交给管理接口得到 `invalid domain name`。未找到把完整 `chrome-extension://<id>` 纳入该白名单的官方配置 |
| 换商店 ID、增加扩展权限 | [主机权限](https://developer.chrome.com/docs/extensions/develop/concepts/network-requests)决定浏览器允许访问哪些目的地址。[CloudBase 校验调用来源](https://docs.cloudbase.net/authentication-v3/method/sdk-init)。当前已收到真实服务端响应。固定 ID 有助于复测，不能据此承诺商店版可用 |
| 自定义域名、备用域名 | [自定义域名](https://docs.cloudbase.net/service/custom-domain)改变目标地址，扩展来源不变。[备用网关](https://docs.cloudbase.net/http-api/basic/overview)处理解析或网络受限，接口与鉴权规则相同。均缺乏解决本次 403 的证据 |
| 官方托管页回跳 | [v3 托管登录页](https://docs.cloudbase.net/api-reference/webv3/authentication#todefaultloginpage)支持重定向。[Chrome Identity](https://developer.chrome.com/docs/extensions/reference/api/identity#method-launchWebAuthFlow)能接收 `https://<id>.chromiumapp.org/*` 回跳。该 HTTPS 地址并不会成为之后后台请求的来源，不能单独解决已测的刷新和 RPC 403 |
| OAuth 或 PKCE | [v3 的第三方身份源流程](https://docs.cloudbase.net/http-api/auth/auth-gen-provider-redirect-uri)不等于自有邮箱的授权服务。插件 Auth OpenAPI 出现 `code_verifier` 字段，未找到适用于 T1 邮箱登录、扩展回调、单次换取会话的完整受支持流程。[v4 的明确示例](https://docs.cloudbase.net/authentication-v4/method/oauth)不能直接套用到 v3 |
| 受控后端 | 仅作为条件候选。同样受来源限制的网关前面再放一个函数也可能失败。先验证入口和授权交换，再讨论实现。不得扩大白名单、伪造 Origin、放宽 CSP、使用密码代理或把管理凭据放进扩展 |

检索范围为 CloudBase 插件文档、Auth OpenAPI、腾讯 HTTP API、Web SDK 3.13.0 发布包、官方更新日志与 Chrome 扩展文档。未查到支持承诺不代表平台永远无法支持。

## 4. 技术方案，等待确认

**优先争取厂商支持的直连。** 若能在不放宽策略的前提下精确登记正式扩展来源，用固定 ID 复测认证、用户读取、刷新、退出和[普通用户 PostgREST RPC](https://docs.cloudbase.net/http-api/pgdb/postgresql-restful-api)。全部通过才回到原方案，仍须按 V02、V05 验证双端重启、身份存活、已验证邮箱、同账号正例及跨账号拒绝。

**若直连不能成立，候选方案是单一受控服务，同时承担登录衔接和限定范围的同步请求。** 保留现有本地优先资料库和显式开通流程。先评估 T1 已支持的云函数 V2，再比较云托管的入口控制和费用。两者均未部署。下列均为设计条件。

1. **入口可达性。** 先让平台确认哪种 HTTPS 入口支持精确接受指定扩展来源，同时拒绝其他来源。只验证无用户数据的健康检查和拒绝对照。若托管层在应用代码前拒绝请求，或仅能通过全局关闭校验解决，停止该入口。域名、证书和备案条件另核。来源校验不作为用户身份。
2. **登录衔接。** 仅使用官方支持的交互式邮箱登录和一次性授权交换。扩展通过 Chrome Identity 发起，将一次性事务绑定到发起端、环境、回调地址及有效期，校验 `state`，平台支持时使用 PKCE。后端按官方约定完成交换。回跳不携带密码、用户令牌、长期凭据或资料。若官方只能回传长期凭据，或不能证明 v3 邮箱登录支持安全交换，停止。不得自行搭建接收 CloudBase 密码的接口。
3. **设备会话。** 服务端保管加密的上游会话，每设备隔离，原子轮换，刷新结果不明时要求重登。扩展通过受限存储保存本设备可撤销的会话凭据，仅后台可使用。退出先停止本机使用，再核对服务端撤销。服务端增加了高价值凭据存储，须单独评估密钥、轮换、审计与清理。
4. **同步调用。** 仅允许固定版本和参数的业务动作，拒绝任意 URL、表名和 SQL。服务端验证账号、邮箱状态、绑定、代次和范围，使用该用户自身的访问令牌调用固定 RPC，保留 GRANT、RLS 与复合引用。不得用管理角色代替用户。另验公开入口不能绕开服务层。登录不触发上传，受保护正文仍在设备端加解密。
5. **停用和回退。** 关闭实验入口，撤销设备会话并清理测试资料，保留本机资料及未传队列。日志只留事件码、耗时和计数。预先验证平台不会记录凭据或业务正文，再允许合成账号。没有通过双端和权限复测前不扩大样本。

**待向腾讯确认的问题，尚未对外发送**

- 是否有官方支持的精确扩展来源登记方式，能同时覆盖 Auth v3 和 PG REST？能否区分解包版和商店版？本例 403 没有错误正文，如何取得不含凭据的拒绝原因？
- 对已有 v3 环境，官方邮箱托管页是否能向登记的 HTTPS 回调返回短时单次授权码？换取会话、回调绑定、撤销及 PKCE 的正式契约在哪里？
- 若必须使用服务入口，云函数 V2 或云托管哪种入口能保留严格来源校验并接受指定扩展？用户态调用 PG 的内网路径和计费归类是什么？云托管 CPU 与内存能否使用当前套餐资源点？

## 5. 上海个人版的成本对比

05:58 查询 T1 当月已报用量 **14.40 / 40,000 点**。PG 151 核秒占 14.36 点，网关 8 次安全调用占 0.04 点。用量可能延迟两天，无法据此计算本轮增量。当前未新增采购。下列均为模型，按 30 天折算，不包含个人版已付月费。没有部署候选后端，也没有实测其容量或延迟。

沿用[前轮 V11 算例](../superpowers/plans/2026-12-31-cloudbase-sync-run.md)，令 N 为月请求量除以一万，H 为所有计费实例的累计小时数。PG 活跃时间和后端实例存活时间是两个变量。为便于比较，三方案均设每天 48 个五分钟 PG 活跃窗口，固定 0.1 GB 平均占盘和 100 次认证。每万次各设 1 GB 计费公网下行、0.1 GB 日志流量、0.3 GB·日存储。假设每次均有一次原有 API 调用，新增后端经 HTTP 接入，内部调用沿用原一笔 API 计量，没有第二份公网下行。

| 每月估算，单位为点 | 1 万次 | 10 万次 |
| --- | ---: | ---: |
| 直连基线，仅作比较 | 21,449.45 | 29,445.50 |
| 云函数 V2，0.5 核 1 GB，120 实例小时 | 34,679.45 | 42,945.50 |
| 云托管，0.25 核 0.5 GiB，120 实例小时，按等值点比较 | 25,049.45 | 33,315.50 |
| 云函数 V2，同规格 720 实例小时 | 100,679.45 | 108,945.50 |
| 云托管，同规格 720 实例小时，按等值点比较 | 42,899.45 | 51,165.50 |

- 依据[上海价格表](https://cloud.tencent.com/document/product/876/127357/)、[数据库计量](https://cloud.tencent.com/document/product/876/120713)及[网关计费调整](https://docs.cloudbase.net/changelog/announcement/http-gateway-traffic-billing)，基线为 `14.25 × 48 × 30 + 36 + 5 + (50 + 800 + 35 + 3.45) × N`。PG 每天多一个活跃窗，每月增加 427.5 点。须关注连接保活与定时探活。
- T1 的 `Backend=cbf` 对应[云函数 V2](https://docs.cloudbase.net/cloud-function/v2)。增量为 `30 × N + 110 × H`。不另叠加 V1 次数费和 GB 秒费。按实例启动成功到销毁的时间计，含保留时间，每实例至少一分钟。H 为 120 时，1 万次总量约占额度 86.7%，10 万次约占 107.4%。假设均抵扣套餐、无其他消耗或折扣，按 1,000 点折 1 元，分别约增付 0 和 2.95 元。用满额度对应的 H 约为 168.37 和 93.22 小时，不能作为安全预算。
- [云托管最小规格](https://docs.cloudbase.net/run/deploy/configuring/resources/cpu-limits)按 `30 × N + (55 × 0.25 + 32 × 0.5) × H` 折算。与 V2 的默认规格不同，吞吐能力不能直接类比。若选相同的 0.5 核 1 GiB，计算单价为 59.5 点/小时。[使用限制](https://docs.cloudbase.net/run/limitation)说明 CPU 和内存不在套餐中，故表内只是等值总消耗。保守按单列现金计算，最小规格 120 和 720 小时分别约 3.57 和 21.42 元，另核对网关、流量与构建等费用，不能认定剩余额度可抵扣。
- 120 小时和 720 小时仅用于比较。实例并行时可能超过 720 小时。按实际账单核查[出流量](https://docs.cloudbase.net/service/egress-traffic)与[构建费用](https://docs.cloudbase.net/changelog/announcement/pipeline-build-billing)。若每个请求再调用一次 API 或认证，则每万次请求相应增加 50 或 500 点。若额外公网回源产生 1 GB 计费下行，再加 800 点。暂未计入域名、额外公网出站、构建、会话存储、密钥管理、新增日志及运维人力。

**决策建议。** 两个候选方案都必须先通过来源和官方授权交换验证。若仅验证可达性，优先评估已确认支持的 V2 最小实验，限制实例数、存活时间与调用量，先核实实际抵扣和既定停止线。按[规格 §12](../superpowers/specs/2026-12-31-cloudbase-sync-spec.md)，预计资源点或获批月预算达到 70% 时预警，达到 90% 时停止扩大试用并复核。V2 在 H 为 120 时，1 万次已超过预警线，10 万次已触发停止线。仅按 40,000 点算，1 万次和 10 万次分别在约 132.01 和 56.86 实例小时达到 90%，未计其他费用及出账延迟。若长期存活且需要更灵活的入口控制，再评估云托管。未得到用户确认前，不创建函数、托管应用、授权回调、域名或新策略。
