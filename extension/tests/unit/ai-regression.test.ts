import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { callAI, callAIStreaming, callAIParagraph, parseStreamText, testConnection } from '@background/ai';
import { getChatCompletionsURL } from '@shared/endpoint';
import { isSingleWord } from '@shared/text';
import { AI_TIMEOUTS } from '@shared/constants';

const provider = { id: 'fixture', name: 'Fixture', baseURL: 'https://fixture.invalid/v1', apiKey: '', model: 'fixture', enabled: true, createdAt: 1 };
const frame = (content: unknown, finish_reason?: string) => `data: ${JSON.stringify({ choices: [{ delta: { content }, finish_reason }] })}\n\n`;
function response(chunks: string[], close = true) {
  const encoder = new TextEncoder();
  return new Response(new ReadableStream({ start(controller) {
    chunks.forEach(chunk => controller.enqueue(encoder.encode(chunk)));
    if (close) controller.close();
  } }), { headers: { 'content-type': 'text/event-stream' } });
}
const translate = () => callAIStreaming(provider, 'bank', 'zh-CN', () => {});
const json = (content: unknown, finish_reason = 'stop') => new Response(JSON.stringify({ choices: [{ message: { content }, finish_reason }] }), { headers: { 'content-type': 'application/json' } });

beforeEach(() => { vi.stubGlobal('fetch', vi.fn()); });
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe('translation failure and retry contracts', () => {
  it.each([
    ['empty completed stream', 'data: [DONE]\n\n'],
    ['only metadata', frame('---phonetic---\n/bæŋk/') + 'data: [DONE]\n\n'],
    ['whitespace', frame('  ') + 'data: [DONE]\n\n'],
    ['application error', 'data: {"error":{"message":"fixture"}}\n\n'],
    ['partial then error', frame('银') + 'data: {"error":{}}\n\n'],
    ['truncated finish', frame('银', 'length')],
    ['unexpected EOF', frame('银行')],
    ['unterminated final event', frame('银行').trimEnd()],
    ['malformed JSON', 'data: {invalid}\n\n'],
    ['invalid content type', frame([{ text: '银行' }]) + 'data: [DONE]\n\n'],
    ['refusal', 'data: {"choices":[{"delta":{"refusal":"fixture"}}]}\n\n'],
  ])('rejects %s instead of returning a cacheable result', async (_name, body) => {
    vi.mocked(fetch).mockResolvedValue(response([body]));
    await expect(translate()).rejects.toThrow();
  });

  it('rejects ordinary JSON returned to a streaming request', async () => {
    vi.mocked(fetch).mockResolvedValue(json('银行'));
    await expect(translate()).rejects.toThrow('SSE');
  });

  it.each([callAI, callAIParagraph])('rejects whitespace JSON content', async fn => {
    vi.mocked(fetch).mockResolvedValue(json(' \n '));
    await expect(fn(provider, 'bank', 'zh-CN')).rejects.toThrow('为空');
  });

  it('rejects truncated nonstreaming output', async () => {
    vi.mocked(fetch).mockResolvedValue(json('partial', 'length'));
    await expect(callAIParagraph(provider, 'text', 'zh-CN')).rejects.toThrow('长度');
  });

  it('does not substitute metadata for a missing translation', () => {
    expect(() => parseStreamText('---explanation---\nmeaning', 'bank', 'fixture')).toThrow('有效译文');
  });
});

describe('SSE event grammar and completion', () => {
  it('supports data without a space, CR line endings and multiple data lines', async () => {
    vi.mocked(fetch).mockResolvedValue(response([
      'data:{"choices":[\rdata:{"delta":{"content":"银行"}}\rdata:]}\r\r',
      'data:[DONE]\r\r',
    ]));
    expect((await translate()).translation).toBe('银行');
  });

  it('handles byte and CRLF boundaries across chunks', async () => {
    const encoded = new TextEncoder().encode(frame('银行') + 'data: [DONE]\r\n\r\n');
    vi.mocked(fetch).mockResolvedValue(new Response(new ReadableStream({ start(c) {
      for (const byte of encoded) c.enqueue(new Uint8Array([byte]));
      c.close();
    } }), { headers: { 'content-type': 'text/event-stream' } }));
    expect((await translate()).translation).toBe('银行');
  });

  it('finishes immediately at DONE without waiting for HTTP close', async () => {
    vi.mocked(fetch).mockResolvedValue(response([frame('银行'), 'data: [DONE]\n\n'], false));
    expect((await translate()).translation).toBe('银行');
  });

  it('finishes a CR-only DONE event without requiring another chunk', async () => {
    vi.mocked(fetch).mockResolvedValue(response([frame('银行').replaceAll('\n', '\r'), 'data:[DONE]\r\r'], false));
    expect((await translate()).translation).toBe('银行');
  });

  it('accepts an explicit stop completion without DONE', async () => {
    vi.mocked(fetch).mockResolvedValue(response([frame('银行', 'stop')], false));
    expect((await translate()).translation).toBe('银行');
  });

  it('keeps CRLF examples and normalizes section line endings', () => {
    const result = parseStreamText('银行\r\n---examples---\r\nA bank.\r\n一家银行。\r\n---\r\nThe bank.\r\n这家银行。', 'bank', 'fixture');
    expect(result.examples).toHaveLength(2);
  });
});

describe('timeouts and cancellation', () => {
  it('times out a fetch that does not settle or observe abort', async () => {
    vi.useFakeTimers();
    vi.mocked(fetch).mockImplementation(() => new Promise(() => {}));
    const rejected = expect(translate()).rejects.toThrow('连接超时');
    await vi.advanceTimersByTimeAsync(AI_TIMEOUTS.requestMs + 1);
    await rejected;
    expect(vi.getTimerCount()).toBe(0);
  });

  it('times out a stalled SSE body', async () => {
    vi.useFakeTimers();
    vi.mocked(fetch).mockResolvedValue(response([], false));
    const rejected = expect(translate()).rejects.toThrow('流响应超时');
    await vi.advanceTimersByTimeAsync(AI_TIMEOUTS.idleMs + 1);
    await rejected;
    expect(vi.getTimerCount()).toBe(0);
  });

  it('applies the total deadline even when heartbeat chunks keep arriving', async () => {
    vi.useFakeTimers();
    let heartbeat: ReturnType<typeof setInterval>;
    vi.mocked(fetch).mockResolvedValue(new Response(new ReadableStream({ start(c) {
      heartbeat = setInterval(() => c.enqueue(new TextEncoder().encode(': heartbeat\n\n')), 10000);
    }, cancel() { clearInterval(heartbeat); } }), { headers: { 'content-type': 'text/event-stream' } }));
    const rejected = expect(translate()).rejects.toThrow('总时限');
    await vi.advanceTimersByTimeAsync(AI_TIMEOUTS.totalMs + 1);
    await rejected;
    expect(vi.getTimerCount()).toBe(0);
  });

  it('does not start a request after cancellation', async () => {
    const controller = new AbortController(); controller.abort();
    await expect(callAIStreaming(provider, 'bank', 'zh-CN', () => {}, undefined, controller.signal)).rejects.toThrow();
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe('configuration and input', () => {
  it.each([
    ['https://fixture.invalid', 'https://fixture.invalid/v1/chat/completions'],
    ['https://fixture.invalid/v1/', 'https://fixture.invalid/v1/chat/completions'],
    ['http://localhost:11434/v1/chat/completions/', 'http://localhost:11434/v1/chat/completions'],
    ['https://fixture.invalid/custom', 'https://fixture.invalid/custom/chat/completions'],
  ])('normalizes %s', (input, expected) => expect(getChatCompletionsURL(input)).toBe(expected));

  it('omits Authorization when the key is empty', async () => {
    vi.mocked(fetch).mockResolvedValue(json('银行'));
    await callAIParagraph(provider, 'bank', 'zh-CN');
    expect(vi.mocked(fetch).mock.calls[0][1]?.headers).not.toHaveProperty('Authorization');
  });

  it('tests actual streaming content and rejects a 200 HTML landing page', async () => {
    vi.mocked(fetch).mockResolvedValue(new Response('<html>fixture</html>', { headers: { 'content-type': 'text/html' } }));
    expect((await testConnection(provider)).ok).toBe(false);
    vi.mocked(fetch).mockResolvedValue(response([frame('OK'), 'data: [DONE]\n\n']));
    expect((await testConnection(provider)).ok).toBe(true);
    expect(JSON.parse(String(vi.mocked(fetch).mock.calls.at(-1)![1]?.body)).stream).toBe(true);
  });

  it('enforces the text limit before contacting the API', async () => {
    await expect(callAIParagraph(provider, 'a'.repeat(5001), 'zh-CN')).rejects.toThrow('5000');
    expect(fetch).not.toHaveBeenCalled();
  });

  it('uses sentence mode for CJK text containing punctuation', () => {
    expect(isSingleWord('这是一个完整的句子。')).toBe(false);
    expect(isSingleWord('今日は晴れです。')).toBe(false);
    expect(isSingleWord('你好')).toBe(true);
    expect(isSingleWord('well-known')).toBe(true);
  });
});
