import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const css = readFileSync(resolve(process.cwd(), 'src/styles/global.css'), 'utf8');

/** 收集选择器列表中包含指定选择器的全部规则体。 */
const rulesFor = (selector: string) =>
  [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
    .filter(([, selectors]) =>
      selectors!.replace(/\/\*[\s\S]*?\*\//g, '').split(',').some((s) => s.trim() === selector),
    )
    .map(([, , body]) => body)
    .join('\n');

describe('全局字号基准', () => {
  it('html 不设字号，避免 Tailwind rem 尺寸整体缩小', () => {
    expect(rulesFor('html')).not.toMatch(/font-size:/);
  });

  it('body 正文基准保持 14px', () => {
    expect(rulesFor('body')).toContain('font-size: 14px;');
  });
});
