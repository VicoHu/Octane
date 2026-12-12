import { describe, it, expect } from 'vitest';
import { displayUrl } from '../displayUrl';

describe('displayUrl', () => {
  it.each([
    ['带路径 → 域名加路径', 'https://github.com/a/b/issues', 'github.com/a/b/issues'],
    ['根网址 → 只留域名', 'https://github.com/', 'github.com'],
    ['末尾斜杠 → 去掉', 'https://docs.example.com/guide/', 'docs.example.com/guide'],
    ['查询参数与锚点 → 不显示', 'https://example.com/list?page=2#top', 'example.com/list'],
    ['带端口 → 保留端口', 'http://127.0.0.1:8080/admin', '127.0.0.1:8080/admin'],
    ['中文路径 → 显示原文', 'https://zh.wikipedia.org/wiki/%E6%B5%8F%E8%A7%88%E5%99%A8', 'zh.wikipedia.org/wiki/浏览器'],
    ['无法解码的路径 → 保留编码', 'https://example.com/%C4%E3', 'example.com/%C4%E3'],
    ['非网页地址 → 原样显示', 'file:///C:/notes/a.html', 'file:///C:/notes/a.html'],
    ['无效网址 → 原样显示', 'not a url', 'not a url'],
  ])('%s', (_name, url, expected) => {
    expect(displayUrl(url)).toBe(expected);
  });
});
