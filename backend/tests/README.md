# D03 · 本地 PostgreSQL 预演

依据 [#111](https://github.com/VicoHu/Octane/issues/111) 与 [P0 规格 §5–6](../../docs/superpowers/specs/2026-12-31-cloudbase-sync-spec.md)。本目录仅供离线测试，禁止上传到托管环境。只有 [身份探针迁移](../cloudbase/migrations/20261231210730_octane_identity_evidence.sql) 用于隔离云环境的能力验证。

在已运行 Podman 并已有 `docker.io/library/postgres:18-bookworm` 镜像的机器，从仓库根执行 `powershell -NoProfile -File backend/tests/pg-p0.ps1`。脚本禁用镜像拉取、网络和镜像数据卷，不映射端口或挂载宿主目录。每次在一次性容器的空库中执行以下步骤，SQL 错误时返回非零，退出自动移除容器。

1. [fixture.sql](fixture.sql) 在事务中创建本地测试角色，以合成声明模拟网关身份函数，故意设置过宽的默认表权限。
2. 执行身份探针迁移。[identity.test.sql](identity.test.sql) 切换普通角色核对 `octane_p0_access_v1()` 的返回值及匿名权限，随后清除合成声明。
3. [status.sql](status.sql) 建立账号与绑定表、同账号同代次外键、RLS 及只读调用者权限函数。水位测试用会话身份模拟 `auth.uid()`，另用 `p0_trust.email_allowed()` 模拟可信的账号存活及邮箱验证结果。
4. [status.test.sql](status.test.sql) 以合成身份核对 RPC、对象权限、行隔离与复合引用，最后回滚。维护角色只负责准备数据和验证复合外键。

## 本地结果与限制

PostgreSQL 18.7 从空库重建通过。匿名角色没有 RPC 执行权。身份探针在角色声明不匹配或主体缺失、空白时返回 SQL NULL，其余情况只返回 `hasOwner`、`hasEmail`、`emailVerified` 三个布尔值。仅顶层 `email_verified` 为 JSON 布尔真值时最后一项才为真，字符串及可编辑资料不算。探针不授予业务权限，也不能证明云端会签发上述声明。

水位测试中，X、Y 使用相同绑定 ID 和代次，分别得到十进制字符串 `9007199254740993` 和 `7`。缺少可信邮箱状态的账号无可见行。跨账号、撤销绑定、协议或范围版本不符、错误代次的请求均返回空结果。直接写入被权限拒绝，跨账号引用被外键拒绝。

**V05 仍待实测。** 普通角色可以通过 SQL 直接读取自己的底行，调用者权限函数依赖此权限。必须在隔离环境另验业务 schema 未暴露、OPA、PostgREST 路由及 schema 选择头均不能绕过 RPC。网关允许直表时停止该方案。真实身份来源、匿名与已注销状态仍须独立核实，任何缺失都应拒绝。不得在托管环境创建上述本地角色、身份函数或默认授权。
