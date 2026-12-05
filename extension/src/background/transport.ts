import type { AIProvider } from '@shared/types';
import { AI_TIMEOUTS } from '@shared/constants';
import { getChatCompletionsURL } from '@shared/endpoint';

export function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw signal.reason ?? new DOMException('翻译已取消', 'AbortError');
}

function requestScope(parent?: AbortSignal) {
  const controller = new AbortController();
  const abort = () => controller.abort(parent?.reason ?? new DOMException('翻译已取消', 'AbortError'));
  if (parent?.aborted) abort();
  else parent?.addEventListener('abort', abort, { once: true });
  const total = setTimeout(() => controller.abort(new Error('AI 请求总时限已到，请重试')), AI_TIMEOUTS.totalMs);
  return {
    signal: controller.signal,
    async wait<T>(operation: Promise<T>, duration: number, message: string): Promise<T> {
      throwIfAborted(controller.signal);
      let listener: () => void = () => {};
      const timeout = setTimeout(() => controller.abort(new Error(message)), duration);
      try {
        return await Promise.race([operation, new Promise<never>((_resolve, reject) => {
          listener = () => reject(controller.signal.reason ?? new DOMException('翻译已取消', 'AbortError'));
          controller.signal.addEventListener('abort', listener, { once: true });
          if (controller.signal.aborted) listener();
        })]);
      } finally {
        clearTimeout(timeout);
        controller.signal.removeEventListener('abort', listener);
      }
    },
    dispose() { clearTimeout(total); parent?.removeEventListener('abort', abort); },
  };
}

/** Event boundaries and data concatenation follow the SSE grammar. */
class EventParser {
  private buffer = '';
  private data: string[] = [];
  private event = '';
  private skipLF = false;
  push(chunk: string, final = false): Array<{ data: string; event: string }> {
    if (this.skipLF && chunk) {
      if (chunk.startsWith('\n')) chunk = chunk.slice(1);
      this.skipLF = false;
    }
    this.buffer += chunk;
    if (this.buffer.length > 250000) throw new Error('AI 流事件过长，请重试');
    const events: Array<{ data: string; event: string }> = [];
    while (true) {
      const index = this.buffer.search(/[\r\n]/);
      if (index < 0) break;
      const line = this.buffer.slice(0, index);
      const width = this.buffer[index] === '\r' && this.buffer[index + 1] === '\n' ? 2 : 1;
      if (!final && this.buffer[index] === '\r' && index === this.buffer.length - 1) this.skipLF = true;
      this.buffer = this.buffer.slice(index + width);
      if (!line) {
        if (this.data.length) events.push({ data: this.data.join('\n'), event: this.event });
        this.data = [];
        this.event = '';
      } else if (!line.startsWith(':')) {
        const colon = line.indexOf(':');
        const field = colon < 0 ? line : line.slice(0, colon);
        let value = colon < 0 ? '' : line.slice(colon + 1);
        if (value.startsWith(' ')) value = value.slice(1);
        if (field === 'data') this.data.push(value);
        if (field === 'event') this.event = value;
      }
    }
    return events;
  }
}

function finishReason(reason: unknown): boolean {
  if (reason == null) return false;
  if (reason === 'stop') return true;
  if (reason === 'length') throw new Error('AI 输出因长度限制中断，请缩短文本后重试');
  if (reason === 'content_filter') throw new Error('AI 接口未提供该文本的译文');
  throw new Error('AI 未正常完成翻译，请重试');
}

export async function requestCompletion(provider: AIProvider, messages: Array<{ role: string; content: string }>, streaming: boolean,
  maxTokens: number, signal?: AbortSignal, onChunk: (delta: string) => void = () => {}): Promise<string> {
  if (!provider || typeof provider.model !== 'string' || !provider.model.trim()) throw new Error('请填写 AI 模型名称');
  const url = getChatCompletionsURL(provider.baseURL);
  const scope = requestScope(signal);
  let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
  try {
    throwIfAborted(scope.signal);
    const key = typeof provider.apiKey === 'string' ? provider.apiKey.trim() : '';
    const response = await scope.wait(fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(key ? { Authorization: `Bearer ${key}` } : {}) },
      body: JSON.stringify({ model: provider.model.trim(), messages, temperature: 0.3, max_tokens: maxTokens, ...(streaming ? { stream: true } : {}) }),
      signal: scope.signal,
    }), AI_TIMEOUTS.requestMs, 'AI 连接超时，请重试');
    if (!response.ok) throw new Error(`AI API 错误 (${response.status})，请检查接口、模型、额度和鉴权`);
    const mime = response.headers?.get('content-type')?.split(';')[0].trim().toLowerCase() ?? '';
    if (!streaming) {
      if (mime !== 'application/json' && mime !== 'text/json' && !mime.endsWith('+json')) throw new Error('API 返回了非 JSON 内容，请检查 Base URL');
      let data;
      try { data = await scope.wait(response.json(), AI_TIMEOUTS.idleMs, 'AI 响应读取超时，请重试'); }
      catch { throwIfAborted(scope.signal); throw new Error('API 返回了无效 JSON，请检查 Base URL'); }
      if (data?.error) throw new Error('AI 接口返回错误，请检查接口配置与额度');
      const choice = data?.choices?.[0];
      finishReason(choice?.finish_reason);
      if (choice?.message?.refusal) throw new Error('AI 接口未提供译文');
      const content = choice?.message?.content;
      if (typeof content !== 'string' || !content.trim()) throw new Error('AI 返回内容为空，请重试');
      return content.trim();
    }
    if (!response.body) throw new Error('响应没有 body，无法流式读取');
    if (mime !== 'text/event-stream') throw new Error('接口未返回 SSE 流式响应，请检查 Base URL 和流式支持');
    reader = response.body.getReader();
    const parser = new EventParser();
    const decoder = new TextDecoder('utf-8', { fatal: true });
    let accumulated = '';
    let complete = false;
    const consume = (events: Array<{ data: string; event: string }>) => {
      for (const event of events) {
        if (event.event === 'error') throw new Error('AI 流返回错误，请重试');
        if (event.data.trim() === '[DONE]') { complete = true; break; }
        let data;
        try { data = JSON.parse(event.data); } catch { throw new Error('AI 流格式无效，请重试'); }
        if (data?.error) throw new Error('AI 流返回错误，请检查接口配置与额度');
        if (!Array.isArray(data?.choices)) throw new Error('AI 流缺少 choices，请检查接口兼容性');
        const choice = data.choices[0];
        if (!choice) continue;
        if (choice.delta?.refusal) throw new Error('AI 接口未提供译文');
        const content = choice.delta?.content;
        if (content != null && typeof content !== 'string') throw new Error('AI 流返回了无效的文本格式');
        if (content) {
          accumulated += content;
          if (accumulated.length > 100000) throw new Error('AI 响应过长，请缩短文本后重试');
          onChunk(content);
        }
        if (finishReason(choice.finish_reason)) { complete = true; break; }
      }
    };
    while (!complete) {
      const { done, value } = await scope.wait(reader.read(), AI_TIMEOUTS.idleMs, 'AI 流响应超时，请重试');
      if (done) { consume(parser.push(decoder.decode(), true)); break; }
      consume(parser.push(decoder.decode(value, { stream: true })));
    }
    throwIfAborted(scope.signal);
    if (!complete) throw new Error('AI 流提前结束，译文不完整，请重试');
    if (!accumulated.trim()) throw new Error('AI 返回内容为空，请重试');
    return accumulated.trim();
  } finally {
    scope.dispose();
    if (reader) {
      try { void reader.cancel().catch(() => {}); reader.releaseLock(); } catch { /* already closed */ }
    }
  }
}
