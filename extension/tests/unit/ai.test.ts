import { describe, it, expect, vi, beforeEach } from 'vitest';

describe('AI module', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  const provider = {
    id: 'test-1',
    name: 'Test AI',
    baseURL: 'https://api.test.com/v1',
    apiKey: 'sk-test',
    model: 'gpt-4o-mini',
    enabled: true,
    createdAt: Date.now(),
  };

  // Plain text format used by the new prompt
  const plainTextResponse = `你好
---phonetic---
həˈloʊ
---pos---
感叹词
---explanation---
"Hello"是英语中最常见的问候语
---examples---
Hello, how are you?
你好，你好吗？
---
Hello world!
你好世界！
---
Say hello to my friend.
跟我朋友打个招呼。`;

  it('constructs correct API request and parses plain text format', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      headers: new Headers({ 'content-type': 'application/json' }),
      json: async () => ({
        choices: [
          {
            message: {
              content: plainTextResponse,
            },
          },
        ],
      }),
    });
    vi.stubGlobal('fetch', fetchMock);

    const { callAI } = await import('@background/ai');
    const result = await callAI(provider, 'hello', 'zh-CN');

    expect(fetchMock).toHaveBeenCalledOnce();
    const [url, options] = fetchMock.mock.calls[0];
    expect(url).toBe('https://api.test.com/v1/chat/completions');
    expect(options.headers.Authorization).toBe('Bearer sk-test');

    expect(result.translation).toBe('你好');
    expect(result.phonetic).toBe('həˈloʊ');
    expect(result.partOfSpeech).toBe('感叹词');
    expect(result.explanation).toBe('"Hello"是英语中最常见的问候语');
    expect(result.examples).toHaveLength(3);
    expect(result.examples![0]).toBe('Hello, how are you?\n你好，你好吗？');
    expect(result.provider).toBe('Test AI');
  });

  it('handles API errors gracefully', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: false,
        status: 401,
        text: async () => 'Unauthorized',
      }),
    );

    const { callAI } = await import('@background/ai');
    await expect(callAI(provider, 'hello', 'zh-CN')).rejects.toThrow('AI API 错误 (401)');
  });

  it('handles plain text without separators as translation', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        headers: new Headers({ 'content-type': 'application/json' }),
        json: async () => ({
          choices: [{ message: { content: 'Just a plain translation' } }],
        }),
      }),
    );

    const { callAI } = await import('@background/ai');
    const result = await callAI(provider, 'hello', 'zh-CN');
    expect(result.translation).toBe('Just a plain translation');
  });

  it('testConnection returns latency on success', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        headers: new Headers({ 'content-type': 'text/event-stream' }),
        body: makeSSEStream(['data: {"choices":[{"delta":{"content":"OK"}}]}\n\ndata: [DONE]\n\n']),
      }),
    );

    const { testConnection } = await import('@background/ai');
    const result = await testConnection(provider);
    expect(result.ok).toBe(true);
    expect(result.latency).toBeGreaterThanOrEqual(0);
  });

  it('testConnection returns error on failure', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockRejectedValue(new Error('Network error')),
    );

    const { testConnection } = await import('@background/ai');
    const result = await testConnection(provider);
    expect(result.ok).toBe(false);
    expect(result.error).toBe('Network error');
  });

  // ========== parseStreamText tests ==========

  it('parseStreamText parses complete plain text format', async () => {
    const { parseStreamText } = await import('@background/ai');
    const result = parseStreamText(plainTextResponse, 'hello', 'Test AI');

    expect(result.original).toBe('hello');
    expect(result.translation).toBe('你好');
    expect(result.phonetic).toBe('həˈloʊ');
    expect(result.partOfSpeech).toBe('感叹词');
    expect(result.explanation).toBe('"Hello"是英语中最常见的问候语');
    expect(result.examples).toHaveLength(3);
    expect(result.examples![0]).toBe('Hello, how are you?\n你好，你好吗？');
    expect(result.examples![1]).toBe('Hello world!\n你好世界！');
    expect(result.examples![2]).toBe('Say hello to my friend.\n跟我朋友打个招呼。');
    expect(result.provider).toBe('Test AI');
  });

  it('parseStreamText handles text without separators', async () => {
    const { parseStreamText } = await import('@background/ai');
    const result = parseStreamText('Just a translation', 'test', 'P');

    expect(result.translation).toBe('Just a translation');
    expect(result.phonetic).toBeUndefined();
    expect(result.partOfSpeech).toBeUndefined();
    expect(result.explanation).toBeUndefined();
    expect(result.examples).toBeUndefined();
  });

  it('parseStreamText handles partial text (translation + phonetic only)', async () => {
    const { parseStreamText } = await import('@background/ai');
    const partial = `你好
---phonetic---
həˈloʊ`;
    const result = parseStreamText(partial, 'hello', 'P');

    expect(result.translation).toBe('你好');
    expect(result.phonetic).toBe('həˈloʊ');
    expect(result.explanation).toBeUndefined();
    expect(result.examples).toBeUndefined();
  });

  // ========== isSingleWord tests ==========

  it('isSingleWord returns true for a single English word', async () => {
    const { isSingleWord } = await import('@background/ai');
    expect(isSingleWord('hello')).toBe(true);
    expect(isSingleWord('well-known')).toBe(true);
    expect(isSingleWord('café')).toBe(true);
  });

  it('isSingleWord returns false for English phrases/sentences', async () => {
    const { isSingleWord } = await import('@background/ai');
    expect(isSingleWord('hello world')).toBe(false);
    expect(isSingleWord('this is a sentence')).toBe(false);
  });

  it('isSingleWord handles CJK characters correctly', async () => {
    const { isSingleWord } = await import('@background/ai');
    expect(isSingleWord('你好')).toBe(true);
    expect(isSingleWord('翻译')).toBe(true);
    expect(isSingleWord('四个字的')).toBe(true); // 4 chars, still a word
    expect(isSingleWord('这是一个很长的句子')).toBe(false); // > 4 chars
  });

  it('isSingleWord returns false for empty/whitespace input', async () => {
    const { isSingleWord } = await import('@background/ai');
    expect(isSingleWord('')).toBe(false);
    expect(isSingleWord('  ')).toBe(false);
  });

  // ========== parseStreamText with sentence (no separators) ==========

  it('parseStreamText handles sentence translation with only explanation', async () => {
    const { parseStreamText } = await import('@background/ai');
    const raw = `这是一个测试句子的翻译结果
---explanation---
语法分析：这是一个简单的陈述句。
难点词汇：无特别难点。`;
    const result = parseStreamText(raw, 'This is a test sentence', 'Test AI');
    expect(result.translation).toBe('这是一个测试句子的翻译结果');
    expect(result.explanation).toContain('语法分析');
    expect(result.phonetic).toBeUndefined();
    expect(result.partOfSpeech).toBeUndefined();
    expect(result.examples).toBeUndefined();
  });

  // ========== callAIStreaming tests ==========

  function makeSSEStream(chunks: string[]) {
    let index = 0;
    const encoder = new TextEncoder();
    return new ReadableStream<Uint8Array>({
      pull(controller) {
        if (index < chunks.length) {
          controller.enqueue(encoder.encode(chunks[index]));
          index++;
        } else {
          controller.close();
        }
      },
    });
  }

  it('callAIStreaming calls onChunk with delta fragments and returns parsed result', async () => {
    // Split the plain text response into chunks simulating token-by-token streaming
    const chunk1 = plainTextResponse.slice(0, 10);
    const chunk2 = plainTextResponse.slice(10, 50);
    const chunk3 = plainTextResponse.slice(50);

    const sseChunks = [
      `data: ${JSON.stringify({ choices: [{ delta: { content: chunk1 } }] })}\n\n`,
      `data: ${JSON.stringify({ choices: [{ delta: { content: chunk2 } }] })}\n\n`,
      `data: ${JSON.stringify({ choices: [{ delta: { content: chunk3 } }] })}\n\n`,
      `data: [DONE]\n\n`,
    ];

    const stream = makeSSEStream(sseChunks);

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        body: stream,
        headers: new Headers({ 'content-type': 'text/event-stream' }),
      }),
    );

    const { callAIStreaming } = await import('@background/ai');
    const onChunk = vi.fn();
    const result = await callAIStreaming(provider, 'hello', 'zh-CN', onChunk);

    // onChunk should be called with delta fragments (not accumulated)
    expect(onChunk).toHaveBeenCalledTimes(3);
    expect(onChunk.mock.calls[0][0]).toBe(chunk1);
    expect(onChunk.mock.calls[1][0]).toBe(chunk2);
    expect(onChunk.mock.calls[2][0]).toBe(chunk3);

    expect(result.translation).toBe('你好');
    expect(result.phonetic).toBe('həˈloʊ');
    expect(result.explanation).toBe('"Hello"是英语中最常见的问候语');
    expect(result.examples).toHaveLength(3);
    expect(result.provider).toBe('Test AI');
  });

  it('callAIStreaming handles API error', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: false,
        status: 500,
        text: async () => 'Internal Server Error',
      }),
    );

    const { callAIStreaming } = await import('@background/ai');
    const onChunk = vi.fn();
    await expect(callAIStreaming(provider, 'hello', 'zh-CN', onChunk)).rejects.toThrow('AI API 错误 (500)');
    expect(onChunk).not.toHaveBeenCalled();
  });

  it('callAIStreaming handles missing response body', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        body: null,
      }),
    );

    const { callAIStreaming } = await import('@background/ai');
    const onChunk = vi.fn();
    await expect(callAIStreaming(provider, 'hello', 'zh-CN', onChunk)).rejects.toThrow('响应没有 body');
  });

  it('callAIStreaming falls back to raw text when no separators present', async () => {
    const sseChunks = [
      `data: ${JSON.stringify({ choices: [{ delta: { content: 'This is just plain text' } }] })}\n\n`,
      `data: [DONE]\n\n`,
    ];

    const stream = makeSSEStream(sseChunks);

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        body: stream,
        headers: new Headers({ 'content-type': 'text/event-stream' }),
      }),
    );

    const { callAIStreaming } = await import('@background/ai');
    const onChunk = vi.fn();
    const result = await callAIStreaming(provider, 'hello', 'zh-CN', onChunk);

    expect(result.translation).toBe('This is just plain text');
  });

  it('callAIParagraph returns plain translation string', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        headers: new Headers({ 'content-type': 'application/json' }),
        json: async () => ({
          choices: [{ message: { content: '  这是一段翻译文本。  ' } }],
        }),
      }),
    );

    const { callAIParagraph } = await import('@background/ai');
    const result = await callAIParagraph(provider, 'This is a paragraph.', 'zh-CN');

    expect(result).toBe('这是一段翻译文本。');

    const fetchCall = (fetch as ReturnType<typeof vi.fn>).mock.calls[0];
    const body = JSON.parse(fetchCall[1].body);
    // Should use simplified prompt, not word/sentence prompt
    expect(body.messages[0].content).toContain('professional translator');
    expect(body.messages[0].content).toContain('zh-CN');
    expect(body.messages[1].content).toBe('This is a paragraph.');
    expect(body.max_tokens).toBe(4000);
    // Should NOT be streaming
    expect(body.stream).toBeUndefined();
  });

  it('callAIParagraph throws on API error', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: false,
        status: 429,
        text: async () => 'Rate limited',
      }),
    );

    const { callAIParagraph } = await import('@background/ai');
    await expect(callAIParagraph(provider, 'text', 'zh-CN')).rejects.toThrow('AI API 错误 (429)');
  });
});
