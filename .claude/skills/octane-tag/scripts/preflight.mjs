#!/usr/bin/env node
// octane-tag 打 tag 前置检查。只读：除 git fetch 外不修改任何本地或远端状态。
// 用法：node .claude/skills/octane-tag/scripts/preflight.mjs [版本号] [--sha <commit>]
//   版本号默认取目标提交的 package.json；目标提交默认为 origin/master 主线上最近一次改动 VERSION 的提交（版本 PR 的 merge commit）。
// 输出：⛔ 阻断 / ⚠️ 风险（需维护者确认）/ ✅ 通过 / ℹ️ 信息。退出码：0 = 全部通过，1 = 有风险，2 = 有阻断。
import { execFileSync } from "node:child_process";

const run = (cmd, args) => execFileSync(cmd, args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
const tryRun = (cmd, args) => {
  try {
    return run(cmd, args);
  } catch {
    return null;
  }
};
const git = (...args) => run("git", args);
const lines = (text) => (text ? text.split("\n").filter(Boolean) : []);
// 用 cat-file 而非 git show <rev>:<path>：部分挂载盘上后者会把参数当路径 stat 而报错。
const fileAt = (rev, path) => tryRun("git", ["cat-file", "-p", `${rev}:${path}`])?.replace(/\r/g, "") ?? null;

const results = [];
const report = (level, title, details = []) => results.push({ level, title, details });
const ICON = { block: "⛔", risk: "⚠️", ok: "✅", info: "ℹ️" };

function finish(summary) {
  for (const { level, title, details } of results) {
    console.log(`${ICON[level]} ${title}`);
    for (const d of details) console.log(`    ${d}`);
  }
  const count = (level) => results.filter((r) => r.level === level).length;
  if (summary) console.log(`\n${summary}`);
  console.log(`结论：阻断 ${count("block")} · 风险 ${count("risk")} · 通过 ${count("ok")}`);
  process.exit(count("block") ? 2 : count("risk") ? 1 : 0);
}

const parse = (v) => v.replace(/^v/, "").split(".").map(Number);
const compare = (a, b) => {
  const [pa, pb] = [parse(a), parse(b)];
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d) return d;
  }
  return 0;
};

// ---- 参数 ----
const args = process.argv.slice(2);
const shaIndex = args.indexOf("--sha");
const shaArg = shaIndex >= 0 ? args.splice(shaIndex, 2)[1] : undefined;

// ---- 环境 ----
if (tryRun("gh", ["auth", "status"]) === null) {
  report("block", "gh 未登录", ["先执行 gh auth login"]);
  finish();
}
// 不加 --prune：与 --tags 同用会删掉仅存在于本地的 tag，正好掩盖下面要检查的本地残留 tag。
try {
  git("fetch", "origin", "--tags", "--quiet");
} catch (error) {
  report("block", "git fetch 失败（本地 tag 与远端同名 tag 冲突时也会失败）", lines(String(error.stderr)));
  finish();
}
const repo = run("gh", ["repo", "view", "--json", "nameWithOwner", "-q", ".nameWithOwner"]);

// ---- 目标提交与版本号 ----
const sha = shaArg
  ? tryRun("git", ["rev-parse", "--verify", `${shaArg}^{commit}`])
  : git("log", "--first-parent", "-1", "--format=%H", "origin/master", "--", "VERSION");
if (!sha) {
  report("block", `找不到目标提交 ${shaArg ?? ""}`.trim());
  finish();
}
const short = sha.slice(0, 7);
const subject = git("log", "-1", "--format=%s", sha);
const pkgAt = fileAt(sha, "package.json");
const ver = (args[0] ?? (pkgAt ? JSON.parse(pkgAt).version : "")).replace(/^v/, "");
const tag = `v${ver}`;

if (tryRun("git", ["merge-base", "--is-ancestor", sha, "origin/master"]) === null) {
  report("block", `目标提交 ${short} 不在 origin/master 上`, ["tag 只能打在已合并进 master 的提交上"]);
}

const formatOk = /^(0|[1-9]\d{0,4})(\.(0|[1-9]\d{0,4})){3}$/.test(ver) && parse(ver).every((n) => n <= 65535);
if (formatOk) report("ok", `版本号格式合法：${ver}`);
else
  report("block", `版本号格式不合法：${ver || "(空)"}`, ["须为 4 段，每段 0–65535 且无前导零（见 octane-versioning）"]);

const changelog = fileAt(sha, "CHANGELOG.md") ?? "";
const atSha = {
  "package.json": pkgAt ? JSON.parse(pkgAt).version : undefined,
  VERSION: fileAt(sha, "VERSION")?.trim(),
  "CHANGELOG.md 最新段": changelog.match(/^## \[([^\]]+)\]/m)?.[1],
};
const mismatched = Object.entries(atSha).filter(([, v]) => v !== ver);
if (mismatched.length) {
  report(
    "block",
    `目标提交 ${short} 处的版本号与 ${ver} 不一致`,
    mismatched.map(([file, v]) => `${file}：${v ?? "(缺失)"}`),
  );
} else {
  report("ok", `目标提交 ${short}「${subject}」：package.json / VERSION / CHANGELOG 均为 ${ver}`);
}

// ---- tag / Release 是否已存在 ----
const remoteTag = git("ls-remote", "--tags", "origin", `refs/tags/${tag}`);
const localTag = tryRun("git", ["rev-parse", "-q", "--verify", `refs/tags/${tag}^{commit}`]);
if (remoteTag)
  report("block", `${tag} 已存在于远端，指向 ${remoteTag.slice(0, 7)}`, [
    "该版本已发布；新改动需先用 octane-release-prep 升版本号",
  ]);
else if (localTag)
  report("risk", `本地有未推送的同名 tag ${tag}，指向 ${localTag.slice(0, 7)}`, [
    "可能是上次打错或推送失败的残留；确认后执行 git tag -d 删除再继续",
  ]);
else report("ok", `${tag} 尚未打过`);

if (tryRun("gh", ["release", "view", tag, "--json", "url"]) !== null) {
  report("block", `GitHub Release ${tag} 已存在`, ["可能被手动创建过；先和维护者确认如何处理"]);
}

// ---- 版本递增 ----
const previous = lines(git("tag", "--list", "v*"))
  .filter((t) => t !== tag && /^v\d+(\.\d+)*$/.test(t))
  .sort(compare)
  .at(-1);
if (previous && formatOk) {
  if (compare(ver, previous) <= 0) {
    report("block", `${ver} 不大于上一个版本 ${previous}`, ["商店和 CI 都要求版本号递增"]);
  } else {
    const [a, b] = [parse(ver), parse(previous)];
    const i = a.findIndex((n, k) => n !== (b[k] ?? 0));
    const legal = a[i] === (b[i] ?? 0) + 1 && a.slice(i + 1).every((n) => n === 0);
    if (legal) report("ok", `版本递增合法：${previous} → ${tag}`);
    else
      report("risk", `版本跳号或低位未归零：${previous} → ${tag}`, [
        "按 octane-versioning：被升的段加 1，其后各段归零",
      ]);
  }
}

// ---- 版本提交本身 ----
const prs = JSON.parse(tryRun("gh", ["api", `repos/${repo}/commits/${sha}/pulls`]) ?? "[]");
const versionPr = prs.find((p) => p.merged_at);
if (versionPr) report("ok", `目标提交来自已合并的 PR #${versionPr.number}「${versionPr.title}」`);
else report("risk", "目标提交不是 PR 合并产生的（直接推送到 master）", ["确认这次版本改动已经过检查"]);

const checks = JSON.parse(
  tryRun("gh", [
    "api",
    `repos/${repo}/commits/${sha}/check-runs`,
    "--jq",
    "[.check_runs[] | {name, status, conclusion}]",
  ]) ?? "[]",
);
const failing = checks.filter(
  (c) => c.status !== "completed" || !["success", "neutral", "skipped"].includes(c.conclusion),
);
if (!checks.length) report("info", "目标提交没有 CI 检查记录");
else if (failing.length)
  report(
    "risk",
    `目标提交有 ${failing.length} 项 CI 检查未通过或未完成`,
    failing.map((c) => `${c.name}：${c.conclusion ?? c.status}`),
  );
else report("ok", `目标提交的 ${checks.length} 项 CI 检查全部通过`);

// ---- 本次发版范围内的改动是否都经过了版本准备（写进 CHANGELOG）----
// 版本未递增时范围为空，检查无意义（上面已阻断），跳过以免误报「均已写入」。
if (previous && formatOk && compare(ver, previous) > 0) {
  const section = changelog.split(/^(?=## \[)/m).find((s) => s.startsWith(`## [${ver}]`)) ?? "";
  const missing = [];
  const direct = [];
  const commits = lines(git("log", "--first-parent", "--format=%h%x09%s", `${previous}..${sha}`));
  for (const [hash, msg] of commits.map((l) => l.split("\t"))) {
    const n = msg.match(/^Merge pull request #(\d+)/)?.[1] ?? msg.match(/\(#(\d+)\)$/)?.[1];
    if (!n) {
      if (!sha.startsWith(hash)) direct.push(`${hash} ${msg}`); // 目标提交本身已在上面单独报告
      continue;
    }
    // 单独的 release/vX 版本 PR 只改版本文件，本身不需要写进 CHANGELOG。
    if (versionPr && Number(n) === versionPr.number && versionPr.head.ref.startsWith("release/")) continue;
    const pr = JSON.parse(run("gh", ["pr", "view", n, "--json", "title,closingIssuesReferences"]));
    const refs = [n, ...pr.closingIssuesReferences.map((issue) => String(issue.number))];
    if (!refs.some((r) => new RegExp(`#${r}(?!\\d)`).test(section))) missing.push(`#${n} ${pr.title}`);
  }
  if (missing.length) {
    report(
      "risk",
      `${missing.length} 个已合并 PR 在 CHANGELOG [${ver}] 段中未被提及（按 PR 号及其关闭的 issue 号匹配）`,
      [...missing, "可能漏记；如果确实是不需要记录的内部改动，可以忽略"],
    );
  } else {
    report("ok", `${previous} 之后合并的 PR 均已写入 CHANGELOG`);
  }
  if (direct.length) report("risk", `${direct.length} 个提交直接推送到 master（未经 PR）`, direct);
}

const after = lines(git("log", "--first-parent", "--format=%h %s", `${sha}..origin/master`));
if (after.length) {
  report("risk", `目标提交之后 master 又合并了 ${after.length} 个提交，它们不会包含在 ${tag} 中`, [
    ...after,
    "如果需要包含，先用 octane-release-prep 重新定版",
  ]);
} else {
  report("ok", "目标提交就是 origin/master 的最新提交");
}

// ---- 其他打开的 PR ----
const open = JSON.parse(
  run("gh", ["pr", "list", "--state", "open", "--base", "master", "--json", "number,title,files"]),
);
const VERSION_FILES = ["VERSION", "package.json", "CHANGELOG.md"];
const touching = open.filter((p) => p.files.some((f) => VERSION_FILES.includes(f.path)));
if (touching.length) {
  report("risk", `${touching.length} 个打开的 PR 也改了 VERSION / package.json / CHANGELOG`, [
    ...touching.map((p) => `#${p.number} ${p.title}`),
    "确认其中没有另一个未合并的版本 PR",
  ]);
}
const others = open.filter((p) => !touching.includes(p));
if (others.length)
  report(
    "info",
    `${others.length} 个打开的 PR 未合并，不会包含在 ${tag} 中`,
    others.map((p) => `#${p.number} ${p.title}`),
  );

// ---- 本地状态 ----
const dirty = lines(git("status", "--porcelain"));
if (dirty.length) {
  report("risk", `本地工作区有 ${dirty.length} 处未提交改动`, [
    ...dirty.slice(0, 10).map((l) => l.trim()),
    ...(dirty.length > 10 ? [`……共 ${dirty.length} 处`] : []),
    "tag 打在远端提交上不受影响，但 pre-push hook 会在当前工作区跑 typecheck + test",
  ]);
} else {
  report("ok", "本地工作区干净");
}

const current = git("branch", "--show-current");
const ahead = lines(
  git("for-each-ref", "--format=%(refname:short)\t%(upstream:short)\t%(upstream:track)", "refs/heads"),
)
  .map((l) => l.split("\t"))
  .filter(([, upstream, track]) => upstream && /ahead/.test(track));
const important = ahead.filter(([branch]) => branch === current || branch === "master");
if (important.length) {
  report("risk", "有未推送的本地提交", [
    ...important.map(([branch, upstream, track]) => `${branch} → ${upstream} ${track}`),
    "确认它们不是本该包含在这次发版里的改动",
  ]);
} else {
  report("ok", `${[...new Set([current, "master"].filter(Boolean))].join(" / ")} 没有未推送的提交`);
}
const rest = ahead.filter((entry) => !important.includes(entry));
if (rest.length)
  report(
    "info",
    "其他本地分支有未推送提交",
    rest.map(([branch, upstream, track]) => `${branch} → ${upstream} ${track}`),
  );

// ---- 推送 tag 后会不会自动发布 ----
if (tryRun("git", ["cat-file", "-e", `${sha}:.github/workflows/release.yml`]) !== null) {
  report("ok", "目标提交包含 .github/workflows/release.yml，推送 tag 后 CI 会自动创建 Release");
} else {
  report("risk", "目标提交不包含 .github/workflows/release.yml", [
    "推送 tag 不会自动创建 Release，之后需要用 octane-release 手动发布",
  ]);
}

finish(`目标：${tag} → ${short}（${subject}）`);
