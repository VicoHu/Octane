import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const css = readFileSync(
  resolve(process.cwd(), 'src/entrypoints/home/components/Content/index.module.css'),
  'utf8',
);

describe('Content 视图切换样式', () => {
  it('选中项下划线可见，覆盖 TabsTrigger 默认的 after:opacity-0', () => {
    const indicator = css.match(/\.tabsTrigger\[data-active\]::after\s*\{([^}]*)\}/)?.[1];

    expect(indicator).toContain('opacity: 1;');
    expect(indicator).toContain('background: var(--primary);');
  });

  it('列表与切换项等高且靠左排列，下划线贴合分隔线', () => {
    const list = css.match(/\.tabsList\s*\{([^}]*)\}/)?.[1];
    const trigger = css.match(/\.tabsTrigger\s*\{([^}]*)\}/)?.[1];

    expect(list).toContain('height: 48px;');
    expect(list).toContain('justify-content: flex-start;');
    expect(trigger).toContain('min-height: 48px;');
    expect(trigger).toContain('flex: none;');
  });
});
