# #111 · 隔离环境的扩展入口和会话验证

2027-01-02，均为北京时间。基线 `825cb97` · [PRD](https://github.com/VicoHu/Octane/issues/111) · [验证计划](../superpowers/plans/2026-12-31-cloudbase-sync-poc.md) · [首轮结果](../superpowers/plans/2026-12-31-cloudbase-sync-run.md) · [直连与费用对照](issue-111-cloudbase-mv3-auth.md)

**P1 仍为 No-Go。** T1 的独立 HTTP 路由可以接收指定 MV3 来源。另一次实验中，网页 SDK 建立的普通用户会话可以交给本机 Node 刷新。两段之间缺少可信的登录交接，退出后原访问令牌仍能通过只读 PG 身份探针。继续保留轻量 BFF 候选，尚无必须自建完整账号体系的证据。

## 1. V01 · 固定扩展入口

沿用上海个人版 T1 的默认 HTTP 服务域，客户端仅访问 HTTPS。CloudBase CLI 3.11.1 只读确认目标。用远程插件创建一个[云函数 V2](https://docs.cloudbase.net/cloud-function/v2/http-function)，Node.js 24.11、0.5 核 1 GB、超时 3 秒。只打包[探针](../../backend/cloudbase/extension-probe/index.mts)和可执行的 [scf_bootstrap](../../backend/cloudbase/extension-probe/scf_bootstrap)，无依赖、业务处理、存储或密钥。只接收固定路径的空 POST，精确匹配预设来源。标记头用于区分应用拒绝与上游拒绝。来源不证明账号身份。

- 按[路由跨域规则](https://docs.cloudbase.net/service/safety-domain#cors-validation)仅在新增的随机路径由函数负责来源判断。上游 `WEB_SCF`，透传路径，空探针不要求账号认证。未修改环境白名单、OPA、原路由及网关总开关。平台不接受总限频 4，实际配置为最低总限频 100 QPS、单 IP 4 QPS。创建时请求停用，但回读已启用。后续须按创建即上线处理，先部署默认拒绝的函数，不能依赖事后补策略。
- 两个最小 MV3 解包目录仅声明该测试主机的精确 HTTPS 权限。使用各自新建的浏览器配置，核对后台实际来源。Chrome 和 Edge 使用同一目录，另一个目录生成不同扩展 ID。后台原生 fetch 不设置 Origin、不带凭据、不跟随重定向。无来源对照用本机 Node。未更改 Octane 发行包、未使用商店版。
- 重做时给 `PROBE_ORIGIN` 设置实际的 `chrome-extension://<32 位扩展 ID>`，`PROBE_PATH` 设置 `/octane-p0-<随机小写十六进制串>`，不得复用原有路由。核对唯一上游和限频后再探测。只回收本次创建的路径，确认无引用后再删除本次函数。

**产物记录。** 两个独立目录的 MV3 文件相同，版本 1.0。指定来源为 `chrome-extension://mpfpjhhkebjcjhnabmbpjaflbpjjfijl`，对照为 `chrome-extension://aofgkjlapdaodcpgohpgenjljmbjpmkp`。两端指定来源一致。下列为 SHA-256，合成扩展 ID 仅供定位本轮实验。

| 产物 | 摘要 |
| --- | --- |
| 两份 manifest.json | `853374a7b7c4c89d7afec2e52c58608286c1bf55bdf45c63ddb00d0243c87b48` |
| 两份 check-p0.js | `71894d6105708a945776e5d4e480177ab9ff754e61c5d401d0364b114b04f0a4` |
| 按上传规则在本地重建的 1265 字节函数 ZIP | `2534e2ac00f03068ef45a3754051234a6db6f09d8a2af399aee6d061f8587976` |

ZIP 中依次存入 LF 换行的 index.mts、scf_bootstrap，权限分别为 0644、0755。用 Python zipfile 的 ZipInfo 默认日期和无压缩模式，写入 Unix 普通文件权限。重建摘要未与云端下载包比对。首次回收发生在两轮请求之间，第二次回收及函数删除在会话实验开始前完成。均经回读确认，未单列回收秒级时间。

| 时间 | 客户端 | HTTP | 应用标记 | 请求耗时 |
| --- | --- | ---: | --- | ---: |
| 14:59:30.165 | 指定来源，Chrome for Testing 159.0.8154.112 | 204 | 有 | 1,249 ms |
| 14:59:30.906 | 另一扩展，Chrome 同版本 | 403 | 有 | 79 ms |
| 14:59:31.733 | 指定来源，Edge 159.0.4402.78 | 204 | 有 | 83 ms |
| 14:59:32.095 | 无来源 | 403 | 有 | 未计时 |
| 15:00:20.545 | 单独复查缓存指令，指定来源 Chrome | 204 | 有 | 140 ms |

五次响应体均为 0 字节，未返回跨域许可头。首次精确比较缓存头不匹配，回收首条路由后仅为复查重建同一路径一次。复查确认 HTTPS 响应包含 `no-store`、`no-cache`、`must-revalidate` 和 `max-age=0`。样本不足以推断冷启动或 P95，未验证带认证信息的上游转发、预检及平台日志脱敏。原域支持 HTTP 和 HTTPS，涉及凭据前必须落实仅 HTTPS 的入口。

## 2. V02、V05 · 网页登录与独立刷新

**15:06:34–15:06:43。** 一个无邮箱的随机普通账号，A 用 Chrome，B 用 Edge，版本同上。两次独立启动均用空白本机网页 `http://localhost:8080`，沿用[模块化 SDK 和受限网络适配器](issue-111-cloudbase-mv3-auth.md)。浏览器直接向 T1 发送登录请求。测试程序仅在内存中将 SDK 的会话和原设备标识交给本机 [Node 适配器](../../src/services/sync/auth.ts)，随后关闭对应浏览器。没有把凭据发给云函数。该交接没有验证第一方 HTTPS 页面、扩展回跳、实际设备重启或密钥托管。

| 动作 | 实测 |
| --- | --- |
| 网页 SDK 3.13.0 登录和当前用户查询 | 两端均为 200，主体一致，设备标识不同。账号没有邮箱，两端却都有 `email_confirmed_at` |
| 核对 [OIDC 和 JWKS](https://docs.cloudbase.net/authentication-v3/credential) | 只接受 T1 固定签发方和同源公钥集。按 kid 验 RS256，检查 iss、aud、非空且非 anon 的 sub、exp。两次登录及四次刷新均验签成功，每次都观察到 `role=authenticated`，初次令牌均缺 `email_verified` |
| Node 依序刷新 A、B、A，退出 A，再刷新 B | 四次刷新均为 200，访问和刷新凭据每次均变化，主体不变。两次单端退出均为 200 |
| A 退出后的同一会话 | [在线检查](https://docs.cloudbase.net/http-api/auth/auth-token-introspect)从 200 变为 401。约 0.25 秒后只读 RPC 仍返回 200。原刷新凭据返回 400。B 继续刷新、在线检查和调用 RPC 均为 200 |

**15:07:15–15:09:21。** 换一个新建的无邮箱普通账号，Chrome 网页登录后由 Node 刷新一次。15:07:20.025 [单端退出](https://docs.cloudbase.net/http-api/auth/auth-sign-out)返回 200。固定使用同一份退出前凭据，逐次对照。

| 相对退出时间 | 在线检查 | [只读身份探针](../../backend/cloudbase/migrations/20261231210730_octane_identity_evidence.sql) |
| --- | ---: | --- |
| 退出前 | 200，同主体 | 200，有主体、无邮箱、未验证 |
| +5 秒 | 401 | 200，同一组布尔值 |
| +30 秒 | 401 | 200，同一组布尔值 |
| +120 秒 | 401 | 200，同一组布尔值 |

这证明两个入口的撤销结果在观察期内有差异。只读函数依赖数据库角色及声明，只返回三个布尔值。未测试业务数据访问，不能推断其他接口或整个令牌有效期的表现。未尝试放宽权限。业务操作必须核对可撤销的会话绑定，且直接使用普通用户令牌也不能绕过这项检查。

**邮箱证据。** 在[发布包](https://registry.npmjs.org/@cloudbase/js-sdk/3.13.0)的完整版源码映射 `auth/src/index.ts:2641` 中，确认时间在验证结果的两个分支均取创建时间。模块构建和实测吻合。登录只建立身份。取得经过验证的上游邮箱证据之前，严禁授权业务操作。需用已验证与未验证邮箱对照确认权威字段，不能依赖 SDK 显示时间或邮箱存在性。

## 3. 授权交接仍需验证

T1 实测的发现文档声明 `authorization_code` 和设备码模式，公布的挑战方法为小写 `s256` 和 `plain`。其授权地址为 `<issuer>___/oauth/`，主机名比签发方多三个下划线。仅解析了元数据，未猜改或访问该主机。令牌端点的认证方法仅列 `client_secret_basic` 和 `client_secret_post`。默认客户端类型为 CLIENT，平台为 SERVICE，回调为空，允许范围中未见明确的 email 项。未注册新客户端，扩展不得保管客户端密钥。

[Auth OpenAPI](https://docs.cloudbase.net/openapi/auth.v1.openapi.yaml)的请求结构有 code、code_verifier 和 device_code 字段。[公开换令牌说明](https://docs.cloudbase.net/http-api/auth/auth-grant-token)只列刷新、密码、客户端凭证。SDK 3.13.0 中 `exchangeCodeForSession` 为空实现，`toDefaultLoginPage` 从重定向地址的来源构造登录页。未找到适用于此环境邮箱账号和扩展的完整契约。[CLI 设备码](https://docs.cloudbase.net/cli-v1/device-flow-protocol/)和[第三方身份源](https://docs.cloudbase.net/http-api/auth/auth-gen-provider-redirect-uri)不能据此认定适用。

**候选流程，未实施。** 优先让 CloudBase 托管登录并按官方契约换码。若只能走首方网页，则须具备可信且独立的 HTTPS 登录页。网页用官方 SDK 直接登录，BFF 不接触密码或验证码。禁止脚本外联、第三方资源及含凭据日志。仅在核对上游允许交接后，评估下列步骤。

1. 扩展通过 [Chrome Identity](https://developer.chrome.com/docs/extensions/reference/api/identity#method-launchWebAuthFlow) 发起。绑定随机 state、发起设备、登录页面会话、环境、有效期、精确登记的回调和 [S256 证明](https://www.rfc-editor.org/rfc/rfc9700.html#section-2.1)。页面只经同源 HTTPS 交接上游会话。后端核实身份并轮换，页面停止刷新。回调仅带一次性随机码和 state，原子消费并防止重放。这是 Octane 的交易，不冒充腾讯授权码。
2. 上游凭据仅服务端加密保存，设备之间隔离。扩展后台只持有本设备的受限会话。退出先撤销本地和服务端设备绑定，再核对上游结果。验证断网、重启、并发刷新、旧请求和撤销传播。在线核对不可用时拒绝云操作，保留本机队列。
3. 只接受固定动作和参数。验证会话、令牌、权威邮箱状态、库绑定与代次。以普通用户身份调用固定版本 RPC，保留 RLS。不能接受客户端 accountId，不能代用管理角色。数据库须独立阻断缺少有效授权或已撤销的请求，验证跨账号、直接调用与旧会话均被拒。若无法可靠区分活动绑定，停止业务实验。
4. 在实际打包扩展上复验邮箱注册、登录、找回、改密、双端各刷新两次并重启、单端退出及另一端读写。登录与首次上传分开，授权前业务上传为零，B 端原有资料先预览再智能合并。用最小合成样本验收同步、密文和离线恢复。仍按 D04、D05 依赖逐项推进。

## 4. V11 · 资源和回滚

已删除临时路由、函数和两个合成账号。按本轮两个 UID 分别查得零条，函数数恢复为 0，三个默认域的配置、原有两条路由与网关开关同前。用户名密码可用，邮箱、手机和匿名仍关闭。未发邮件、未新增采购、未操作生产资源。保留原实验的只读 PG 函数。平台计量记录和系统日志不在本轮删除范围。

| T1 已报资源点 | PG | 网关 | 合计 / 40,000 |
| --- | ---: | ---: | ---: |
| 本轮开始 | 213.75 | 0.38 | 214.13 |
| 回收入口后 | 213.75 | 0.38 | 214.13 |
| 合成会话复测后 | 228.11 | 0.38 | 228.49 |

差额 14.36 点均为 PG。平台[用量最多延迟两天](https://cloud.tencent.com/document/product/876/127357)，不能把差额认作实验完整费用。未取得函数实例计费时长。按[网关公告](https://docs.cloudbase.net/changelog/announcement/http-gateway-traffic-billing)五次 HTTP 若全计次数约 0.015 点。按 V2 默认规格，单实例仅计一分钟约 1.83 点，计五分钟约 9.17 点，含保留时间。以上均为条件估算。

按[原模型](issue-111-cloudbase-mv3-auth.md)每月 48 窗/日、1 万请求和 120 实例小时，直连约 21,449 点，V2 约 34,679 点（86.7%），已超过 70% 预警线。10 万请求同样实例时长约 42,946 点，超过 90% 停止线。每万次若另做一次在线检查，按普通 API 每次计费将再加 50 点，若按认证次数计费则加 500 点，未计新增会话存储、域名、密钥和审计。现有超额开关为开，不代表允许超支。不得据此扩大试用。

## 5. 给供应商的最小问题（未发出）

1. 上海 PG、Auth v3，同 SDK 同账号。1 月 1 日 05:57:59–05:58:08，网页登录 200，MV3 后台登录 403 空正文。是否有官方精确登记单个扩展来源、同时支持 Auth 和 PG REST 的方式？
2. 1 月 2 日发现文档给出带三下划线的授权主机，声明授权码及小写 s256。普通邮箱用户的托管授权页、精确回调登记、S256 和单次换码契约是什么？若走第一方 SDK，是否支持同设备由服务端接管刷新？邮箱验证应读取哪个权威字段？
3. 1 月 2 日 15:06:41.152–15:06:41.447 及 15:07:20.025–15:09:20.190，当前设备退出 200，旧会话在线检查 401，普通用户 PG 只读身份探针仍为 200。哪些入口会检查撤销，传播时限是多少？如何在保留用户角色与 RLS 的前提下阻止撤销后的直接访问？
