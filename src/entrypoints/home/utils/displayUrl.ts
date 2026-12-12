/** 网址的简短展示：域名加路径，不含协议、查询参数、锚点和末尾斜杠。非网页地址原样返回。 */
export function displayUrl(url: string): string {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return url;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return url;
  return `${parsed.host}${decodePath(parsed.pathname)}`.replace(/\/+$/, '');
}

function decodePath(pathname: string): string {
  try {
    return decodeURI(pathname);
  } catch {
    // 非 UTF-8 编码（如 GBK）的路径无法解码，保留原样
    return pathname;
  }
}
