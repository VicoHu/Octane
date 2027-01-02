import { build, zip } from 'wxt';

const browserIndex = process.argv.indexOf('--browser');
const browser = browserIndex >= 0 ? process.argv[browserIndex + 1] : undefined;
// --zip：构建并打包到 .output/*.zip（wxt zip 同样残留 handle，CI 依赖此处显式退出）。
const run = process.argv.includes('--zip') ? zip : build;

try {
  if (process.argv.includes('--cloudbase-p0')) {
    const { cloudbaseP0Config } = await import('./cloudbase-p0.ts');
    await run(cloudbaseP0Config(process.env));
  } else {
    await run(browser ? { browser } : undefined);
  }
  // WXT 0.20.x 在当前工具链下完成 build 后仍残留事件循环 handle。
  // core build Promise 已成功 resolve，此处显式退出；真实构建异常仍由 catch 返回非 0。
  process.exit(0);
} catch (error) {
  console.error(error);
  process.exit(1);
}
