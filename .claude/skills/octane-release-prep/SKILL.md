---
name: octane-release-prep
description: Octane 开发完成、确定要发版时运行的发版准备流程：定版本号 → 改 package.json / VERSION / CHANGELOG → 检查并同步 README.md、WHY.md → 提交并开（或更新）PR。PR 合并后的打 tag 交给 octane-tag。用户说「准备发版 / 发个版 / 定版 / bump 版本开 PR / release prep」，或功能做完问「接下来怎么发」时都用它。只想上传 GitHub Release 包（不改版本号）时用 octane-release。
---

# Octane 发版准备

发版分两个阶段，中间隔着一次 PR 合并：

```text
阶段 A（开发完成时）：定版本号 → 改版本文件 → 同步文档 → 提交 → 开 / 更新 PR → 停下
           ↓ 维护者合并 PR
阶段 B（合并之后）  ：交给 octane-tag skill：前置检查 → 打 tag → CI 自动创建 GitHub Release
```

**为什么合并前不打 tag：** CI（`.github/workflows/release.yml`）按 tag 指向的代码构建 Release。如果在 PR 分支上提前打 tag，评审中追加的修改不会进入这次 Release，tag 也不在 master 的主线上（历史 tag 都打在 master 的 merge commit 上）。

## 第 0 步：判断处于哪个阶段

```bash
git fetch origin --tags   # 不加 --prune：与 --tags 同用会删掉仅存在于本地的 tag
LAST=$(git tag --list 'v*' --sort=-v:refname | head -1)                    # 最近一次发版
CUR=$(node -p "require('./package.json').version")                          # 当前分支的版本号
MASTER=$(git cat-file -p origin/master:package.json | node -p 'JSON.parse(require("fs").readFileSync(0, "utf8")).version')
```

| 状态 | 判断条件 | 处理 |
| --- | --- | --- |
| 已合并、未打 tag | `v$MASTER` ≠ `$LAST`，且 `git ls-remote --tags origin "v$MASTER"` 为空 | 本 skill 的工作已完成，改用 **octane-tag** skill 打 tag |
| 已开 PR、等待合并 | `v$CUR` ≠ `$LAST`，且当前分支有打开的版本 PR | 不重复执行，汇报 PR 状态（`gh pr view --json url,state,mergeable,reviewDecision`），提醒合并后再来；维护者要求补改文档时，只做对应修改 |
| 其他 | —— | 进入**阶段 A** |

---

## 阶段 A：准备版本并开 PR

### A1. 前置检查

- **工作区要干净。** `git status --short` 有输出时，问维护者这些改动是否属于这次发版：属于就一起提交，不属于就先处理掉。
- **`gh auth status` 已登录。**

### A2. 确定改动放进哪个 PR

| 当前状态 | 做法 |
| --- | --- |
| 在功能分支，且该分支有未合并、目标为 master 的 PR（`gh pr view --json number,state,baseRefName`） | 版本改动作为一个提交追加到这个 PR，这个 PR 就是版本 PR |
| 在 master | `git pull --ff-only` 后，新建 `release/v<NEW>` 分支（分支名要等 A3 定版后才能确定） |
| 在功能分支但没有 PR，或 PR 已合并 / 关闭 | 问维护者：在这个分支上开 PR，还是切回 master 走单独的 release 分支 |

### A3. 定版本号

按 **octane-versioning** skill 的规则判定，先读 `.claude/skills/octane-versioning/SKILL.md`。

改动的收集范围是「上个 tag 之后已合并的」加上「当前分支未合并的」，两者都会进入这次发版：

```bash
git log --first-parent --oneline "$LAST"..origin/master   # 已合并的 PR
git log --oneline origin/master..HEAD                      # 本分支未合并的提交（在 master 上时为空）
```

把结论（`旧版本 → 新版本` 和逐条归类）展示给维护者，后续步骤中新版本号记为 `$NEW`。结论是 MINOR 或 MAJOR 时，等确认后再继续。

### A4. 更新 CHANGELOG.md

**定版：**
- 文件里有 `## [Unreleased] - 待确定` 时，把这一整行改成 `## [<NEW>] - <今天 YYYY-MM-DD>`；
- 没有时，在第一个 `## [` 之前插入新段。

**补全条目：** 把 A3 收集的改动和段内已有条目逐一对照，补上遗漏的部分。开发期间常有 PR 合并了却没写 CHANGELOG，这一步就是兜底。

**写法沿用现有风格：**
- **分类**按 Keep a Changelog：`Added` / `Changed` / `Fixed` / `Removed` / `Security` / `Internal`，只保留有内容的分类。
- **条目格式**：`- **功能名（#issue）** —— 说明`，中文，讲用户能感知到的价值；实现细节放 `Internal`。
- **`Added` 第一条放本版最主要的功能。** CI 用 `scripts/release-notes.mjs` 从这一段生成 Release 说明：`Added` 第一条的加粗名称会成为 Release 标题，`Internal` 段不会出现在说明里。所以这一段写得好不好，直接决定 Release 页面的质量。

### A5. 同步版本号

只替换版本号字符串，不整体重写文件。Windows 检出的工作区是 CRLF 换行，用 `JSON.stringify` 或 `echo >` 重写会把整份文件的换行符改掉。

```bash
node -e '
  const fs = require("fs");
  const [from, to] = process.argv.slice(1);
  for (const [file, needle] of [["package.json", `"version": "${from}"`], ["VERSION", from]]) {
    const text = fs.readFileSync(file, "utf8");
    if (!text.includes(needle)) throw new Error(`${file} 中找不到 ${needle}`);
    fs.writeFileSync(file, text.replace(needle, needle.replace(from, to)));
  }
' "$CUR" "$NEW"
```

写完用 `git diff --stat package.json VERSION` 确认每个文件只改了一行。

### A6. 检查 README.md 与 WHY.md 是否需要同步

先确定「这次用户可见的变化」（CHANGELOG 新段里 `Internal` 以外的条目），再逐项对照。只改确实受影响的部分，不顺手重写无关段落。

**README.md**（面向开发者和高级用户的项目说明）：

| 章节 | 什么情况需要改 |
| --- | --- |
| 功能 | 新功能 → 加一条；行为改变或功能移除 → 改写或删除对应条目。格式：`- **功能名** — 说明` |
| 技术栈 | 引入或移除主要依赖 |
| 架构 / 项目结构 | 新增或移动入口、目录、服务层 |
| 开发 | `package.json` 的 scripts 增加或改名 |
| 安装到浏览器 | 构建或产物目录变化 |
| 安全设计 | 加密、密钥、权限、CSP 相关变化 |

**WHY.md**（面向终端用户的产品介绍文案，纯文本加 emoji 小标题，不是 Markdown 结构）：

- **只在影响核心卖点时修改。** 例如新增产品模块、新增云同步服务商、新的入口或快捷键。修复和打磨类改动不需要动。
- **保持原有排版风格**：emoji 小标题、`•` 列表、不用 `#` 标题。
- **隐私承诺必须仍然成立。** 如果某个改动与「🛡️ 隐私承诺」或「🔒 本地优先」中的承诺冲突（例如新增了第三方网络请求、新增了数据收集），不要自行改写承诺，停下来告诉维护者。

**没有需要同步的地方也要说明**，例如「README / WHY 无需改动：本版只有修复」，让维护者知道这一项检查过了。

### A7. 验证

```bash
# 三处版本号一致（tag 在阶段 B 由 octane-tag 打）
test "$(tr -d '\r' < VERSION)" = "$NEW" \
  && test "$(node -p "require('./package.json').version")" = "$NEW" \
  && grep -q "^## \[$NEW\] - " CHANGELOG.md && echo "版本号一致"
# 预览 CI 将生成的 Release 说明：检查标题和各分类是否符合预期
node scripts/release-notes.mjs "$NEW" "$LAST" VicoHu/Octane
pnpm run typecheck && pnpm run test
```

### A8. 提交、推送、开 PR

**提交信息**沿用历史格式：

```text
chore(版本): <OLD> → <NEW>，同步 VERSION / package.json / CHANGELOG[ / README / WHY]

- CHANGELOG 定版 [<NEW>] - <日期>，<补了哪些条目>
- README / WHY：<改了什么，或「无需改动」>
```

**推送与 PR：**
- **追加到已有 PR 时：** 推送即可，PR 会自动更新。PR 标题里没有版本号时，用 `gh pr edit` 在标题末尾加上 `（v<NEW>）`，方便合并后识别。
- **release 分支：** 先 `git push -u origin release/v<NEW>`，再用下面的命令开 PR。正文放 CHANGELOG 的新段，以及「合并后打 tag」的提示：
  ```bash
  gh pr create --base master --title "chore(版本): 发布 v<NEW>" --body-file <正文文件>
  ```

### A9. 停下并告知维护者

这个阶段**不打 tag**。向维护者汇报以下内容：
- 版本号及升位理由；
- PR 链接；
- CHANGELOG、README、WHY 各改了什么；
- 下一步：PR 合并后说「打 tag」，由 octane-tag 做前置检查并打 tag；
- 如果 WHY.md 有改动，且这段文案用于商店描述，提醒维护者手动同步到 Chrome / Edge 商店后台。

---

## 常见错误

| 错误 | 后果 | 正确做法 |
| --- | --- | --- |
| 在 PR 分支上提前打 tag | Release 缺少评审期间的修改，tag 不在 master 主线上 | 合并后用 octane-tag 打 tag |
| 只改了 package.json，忘了 VERSION / CHANGELOG | 版本号不一致；CI 找不到 CHANGELOG 段，生成说明失败 | 按 A7 校验四处一致 |
| CHANGELOG 只抄了当前分支的改动 | 漏掉上个 tag 之后已合并的其他 PR | 按 A3 的两个范围收集 |
| 把开发细节写进 Added / Changed | Release 说明变成实现细节，用户读不懂 | 实现细节放 Internal |
| 为凑新功能改写 WHY.md 的隐私承诺 | 对外承诺失实 | 发现冲突就停下，交给维护者决定 |
