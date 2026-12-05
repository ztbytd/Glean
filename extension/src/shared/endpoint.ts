/** Accept a service root, API base path, or the complete chat endpoint. */
export function getChatCompletionsURL(input: string): string {
  if (typeof input !== 'string' || !input.trim()) throw new Error('请填写 AI Base URL');
  let url: URL;
  try { url = new URL(input.trim()); } catch { throw new Error('Base URL 格式无效'); }
  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) {
    throw new Error('Base URL 须为不含账号、查询参数或片段的 HTTP/HTTPS 地址');
  }
  let base = url.pathname.replace(/\/+$/, '');
  if (!base) base = '/v1';
  url.pathname = base.endsWith('/chat/completions') ? base : `${base}/chat/completions`;
  return url.toString();
}
