// 由 CHANGELOG 当前版本段 + octane-release 模板固定支架生成 GitHub Release notes（CI 发版用）。
// 用法：node scripts/release-notes.mjs <version> <prevTag> <owner/repo>  → 输出 Markdown 到 stdout
import { readFileSync } from 'node:fs';

const [version, prevTag, repo] = process.argv.slice(2);
if (!version || !prevTag || !repo) {
  console.error('用法：node scripts/release-notes.mjs <version> <prevTag> <owner/repo>');
  process.exit(1);
}

const block = readFileSync('CHANGELOG.md', 'utf8')
  .split(/^(?=## \[)/m)
  .find((b) => b.startsWith(`## [${version}]`));
if (!block) {
  console.error(`CHANGELOG 找不到版本 ${version} 段`);
  process.exit(1);
}

// CHANGELOG 分类 → 模板章节标题；Internal / 内部 属用户不可见的实现细节，不进 notes。
const SECTION_TITLE = {
  Added: '✨ New Features（新功能）',
  Changed: '🚀 Improvements（改进与优化）',
  Fixed: '🐛 Bug Fixes（问题修复）',
  Security: '🔒 Security（安全修复）',
  Removed: '🗑️ Removed（移除）',
};
const INTERNAL = new Set(['Internal', '内部']);

const date = block.match(/^## \[[^\]]+\] - (\d{4}-\d{2}-\d{2})/)?.[1] ?? new Date().toISOString().slice(0, 10);
const sections = block
  .split(/^(?=### )/m)
  .filter((s) => s.startsWith('### '))
  .map((s) => {
    const [heading, ...rest] = s.split('\n');
    return { name: heading.slice(4).trim(), body: rest.join('\n').trim() };
  })
  .filter((s) => !INTERNAL.has(s.name));

// 标题后缀：Added 段首条加粗功能名（去掉末尾 issue 编号），无新功能则留空。
const feature = sections
  .find((s) => s.name === 'Added')
  ?.body.match(/^- \*\*(.+?)\*\*/m)?.[1]
  .replace(/\s*[（(]#\d+[)）]$/, '');
const zipName = `octane-${version}-chrome.zip`;

const notes = [
  `# Release v${version} — Octane${feature ? ` ${feature}` : ''}`,
  `> **发布日期：** ${date}`,
  '---',
  `## 📥 安装 / 升级（手动安装渠道）

**Chrome / Edge：**

1. 下载下方 Assets 中的 \`${zipName}\` 并解压
2. 打开 \`chrome://extensions/\`（或 \`edge://extensions/\`）
3. 开启「开发者模式」
4. 点击「加载已解压的扩展程序」，选择**解压后的目录**（非 zip 文件本身）

> 💡 已安装旧版本？在扩展管理页点击已装扩展的「重新加载」按钮即可生效，无需先卸载。`,
  '---',
  ...sections.flatMap((s) => [`## ${SECTION_TITLE[s.name] ?? s.name}\n\n${s.body}`, '---']),
  `## 📝 完整变更日志

**代码差异：** [\`${prevTag}...v${version}\`](https://github.com/${repo}/compare/${prevTag}...v${version}) · [CHANGELOG.md](https://github.com/${repo}/blob/v${version}/CHANGELOG.md)`,
  '---',
  `## 📥 Assets

| 文件 | 说明 |
| --- | --- |
| \`${zipName}\` | Chrome / Edge 可加载扩展包（解压后「加载已解压的扩展程序」） |
| \`Source code (zip)\` / \`(tar.gz)\` | GitHub 自动生成的源码快照，**不可直接加载**（无编译后产物） |`,
];

process.stdout.write(`${notes.join('\n\n')}\n`);
