---
name: octane-tag
description: Octane 版本 PR 合并后打发布 tag（v<版本>）的入口。先运行前置检查：本地未提交 / 未推送的提交、版本 PR 是否合并、有没有未经 octane-release-prep 定版的改动混入或漏记进 CHANGELOG、版本号是否合法递增、tag 和 Release 是否已存在、CI 状态等。有风险先和维护者确认，再在版本 PR 的 merge commit 上打 tag 并推送，触发 CI 创建 GitHub Release。用户说「打 tag / 打标签 / 推 tag / 发布 vX / PR 合并了，发吧」时使用。不要绕过它直接手敲 git tag。
---

# Octane 打发布 tag

推送 `v*` tag 会触发 CI 公开发布 GitHub Release。tag 一旦推出去，再删除或改位置就是在改写公开历史，Release 也可能已经生成。所以打 tag 前要把能查的都查一遍，有疑点先问维护者。

在整个发版流程中的位置：

```text
octane-release-prep（定版 + 开 PR）→ 维护者合并 PR → octane-tag（检查 → 打 tag）→ CI 创建 Release
```

## 第 1 步：运行前置检查

```bash
node .claude/skills/octane-tag/scripts/preflight.mjs            # 自动定位目标提交和版本号
node .claude/skills/octane-tag/scripts/preflight.mjs 0.3.2.0    # 指定版本号
node .claude/skills/octane-tag/scripts/preflight.mjs --sha <commit>   # 指定目标提交（见第 2 步）
```

**目标提交的默认定位方式：** origin/master 主线上最近一次改动 `VERSION` 的提交，也就是版本 PR 的 merge commit。之所以不取 master 最新提交，是因为版本 PR 合并之后可能又合并了别的 PR，那些改动没有经过定版。

**脚本是只读的**，除 `git fetch` 外不改动任何东西，大约需要 20 秒（要访问 GitHub）。各项检查：

| 类别 | 检查项 |
| --- | --- |
| 版本号 | 格式合法（4 段、0–65535、无前导零）；目标提交处 package.json / VERSION / CHANGELOG 最新段三者一致；比上一个 tag 大，且按规则递增（不跳号、低位归零） |
| tag / Release | 远端 tag 是否已存在；本地是否残留同名 tag；GitHub Release 是否已存在 |
| 目标提交 | 是否在 origin/master 上；是否经 PR 合并；CI 检查状态 |
| 改动范围 | 上个 tag 到目标提交之间合并的 PR，是否都写进了 CHANGELOG 该版本段；有没有直接推送到 master、未经 PR 的提交；目标提交之后 master 上还有哪些改动不会进入本次发版 |
| GitHub PR | 是否有打开的 PR 也改了 VERSION / package.json / CHANGELOG（可能是另一个版本 PR）；其他打开的 PR 会被列出 |
| 本地 | 工作区是否有未提交改动；当前分支和 master 是否有未推送的提交 |
| 发布链路 | 目标提交是否包含 `.github/workflows/release.yml`；不包含时，推送 tag 不会自动生成 Release |

**输出约定：** ⛔ 阻断、⚠️ 风险、✅ 通过、ℹ️ 信息。退出码 0 表示全部通过，1 表示有风险，2 表示有阻断。

## 第 2 步：根据结果决定

### 有 ⛔ 阻断：停下，不打 tag

向维护者逐条说明阻断原因和处理办法：

| 阻断 | 处理办法 |
| --- | --- |
| 远端 tag 已存在 | 这个版本已经发过。新改动要先用 octane-release-prep 升到新版本 |
| Release 已存在但 tag 不存在 | 可能有人手动建过 Release 或删过 tag，交给维护者判断 |
| 目标提交处版本号不一致 / CHANGELOG 最新段不是该版本 | 版本 PR 不完整，回到 octane-release-prep 修正，合并后再来 |
| 版本号没有递增 / 格式不合法 | 回到 octane-release-prep 按 octane-versioning 重新定版 |
| 目标提交不在 origin/master 上 | 版本 PR 还没合并，或者 `--sha` 指错了 |
| `git fetch` 失败 | 常见原因是本地有同名 tag 但指向别处。先查清楚，再由维护者决定是否删除本地 tag |

### 有 ⚠️ 风险：先问维护者，确认后才继续

不要把脚本输出原样贴给维护者。逐条用一句话说明「这意味着什么」，并附上你的判断，让维护者能快速拍板。例如：

- **CHANGELOG 未提及 #100（替换 UI 设计 skill）**：纯内部改动，不写进 CHANGELOG 也合理，建议忽略。
- **目标提交之后又合并了 #101（新增导出入口）**：这是新功能，不会进入本次发版，会留到下个版本。

然后用 AskUserQuestion 让维护者在「继续打 tag」和「先处理」之间选择。没有得到明确的「继续」就不打 tag。

几类风险的常见处理：
- **本地残留同名 tag。** 维护者确认后执行 `git tag -d v<版本>`，然后重新运行检查。
- **CHANGELOG 漏记，想补上再发。** 开一个补记 CHANGELOG 的 PR，合并后用 `--sha <补记 PR 的 merge commit>` 重新检查。这时脚本会把两个 merge commit 之间的所有改动都算进本次发版。如果中间还夹着别的 PR，它们也会进入本次发版。
- **CHANGELOG 漏记，接受遗漏。** 正常打 tag。CI 生成 Release 后，可以用 `gh release edit v<版本> --notes-file <文件>` 补充说明，CHANGELOG 在下个版本补记。
- **工作区有未提交改动。** pre-push hook 会在当前工作区跑 typecheck 和 test，未提交的改动可能让结果失真。建议先 `git stash`，或在干净的 master 上操作。

### 全部 ✅ 通过（ℹ️ 不影响）：直接进入第 3 步

维护者让你打 tag，这本身就是授权，不需要再问一遍。

## 第 3 步：打 tag 并推送

```bash
git tag "v$VER" "$SHA"        # 轻量 tag，与历史 tag 一致；$SHA 为检查输出「目标：」一行中的提交
git push origin "v$VER"       # husky pre-push 会先跑 typecheck + test
```

**pre-push hook 失败时：**
- 不要用 `--no-verify` 绕过，除非维护者明确同意。
- 先汇报失败原因；如果决定放弃这次推送，执行 `git tag -d "v$VER"` 删掉本地 tag，避免下次检查时被报为残留。

## 第 4 步：跟进 CI 并汇报

```bash
gh run list --workflow release.yml --limit 1
gh run watch <run-id> --exit-status
gh release view "v$VER" --json url,assets -q '.url, .assets[].name'
```

**成功时：** 汇报 Release 链接，确认附件里有 `octane-<VER>-chrome.zip`。如果这个版本的 WHY.md 有改动，提醒维护者同步商店描述。

**失败时：** 用 `gh run view <run-id> --log-failed` 找出失败原因，汇报给维护者。**不要自行删除或改动远端 tag。** 常见的出路有三种：
1. 修好 CI 后执行 `gh run rerun <run-id>`；
2. 用 octane-release skill 手动补发 Release；
3. 维护者明确同意后，删除远端 tag，修复后重新打。
