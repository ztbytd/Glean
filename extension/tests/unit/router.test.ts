import { beforeEach, afterEach, expect, it, vi } from 'vitest';
import { MessageType } from '@shared/types';

const mocks = vi.hoisted(() => ({ config: vi.fn(), provider: vi.fn(), getCached: vi.fn(), setCache: vi.fn(), clearCache: vi.fn(),
  callAI: vi.fn(), stream: vi.fn(), paragraph: vi.fn(), count: vi.fn() }));
vi.mock('@shared/config', () => ({ getConfig: mocks.config, getActiveProvider: mocks.provider, setConfig: vi.fn() }));
vi.mock('@background/cache', () => ({ getCached: mocks.getCached, setCache: mocks.setCache, clearAllCache: mocks.clearCache }));
vi.mock('@background/ai', () => ({ callAI: mocks.callAI, callAIStreaming: mocks.stream, callAIParagraph: mocks.paragraph, testConnection: vi.fn() }));
vi.mock('@background/stats', () => ({ recordTranslation: mocks.count, getStats: vi.fn() }));

const provider = { id: 'fixture', name: 'Fixture', baseURL: 'https://fixture.invalid/v1', model: 'fixture', apiKey: '', enabled: true, createdAt: 1 };
const result = { original: 'bank', translation: '银行', provider: 'Fixture', timestamp: 1 };
const sender = { tab: { id: 7 } } as chrome.runtime.MessageSender;
const req = { text: 'bank', to: 'zh-CN', context: 'Money bank' };
function deferred<T>() { let resolve!: (value: T) => void; const promise = new Promise<T>(done => { resolve = done; }); return { promise, resolve }; }
function port(router: typeof import('@background/router')) {
  const messages: any[] = [], listeners: any[] = [], disconnects: any[] = [];
  const p = { sender, postMessage: (message: any) => messages.push(message), onMessage: { addListener: (fn: any) => listeners.push(fn) }, onDisconnect: { addListener: (fn: any) => disconnects.push(fn) } };
  router.handleTranslatePort(p as any);
  return { messages, emit: (payload: unknown, requestId = 1) => Promise.all(listeners.map(fn => fn({ type: 'stream-translate', payload, requestId }))), close: () => disconnects.forEach(fn => fn()) };
}
beforeEach(() => {
  vi.resetModules(); vi.clearAllMocks();
  mocks.config.mockResolvedValue({ maxTextLength: 5000 }); mocks.provider.mockResolvedValue(provider);
  mocks.getCached.mockResolvedValue(null); mocks.setCache.mockResolvedValue(undefined); mocks.count.mockResolvedValue(undefined);
  mocks.stream.mockResolvedValue(result); mocks.callAI.mockResolvedValue(result); mocks.paragraph.mockResolvedValue('译文');
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

it('emits one error terminal for invalid payload or preparation rejection', async () => {
  const router = await import('@background/router');
  const invalid = port(router); await invalid.emit({ text: null, to: 'zh-CN' });
  expect(invalid.messages).toEqual([expect.objectContaining({ type: 'stream-error' })]);
  mocks.config.mockRejectedValueOnce(new Error('fixture storage failure'));
  const failed = port(router); await failed.emit(req);
  expect(failed.messages).toEqual([expect.objectContaining({ type: 'stream-error', error: 'fixture storage failure' })]);
  expect(mocks.stream).not.toHaveBeenCalled();
});

it('cancels before asynchronous configuration preparation finishes', async () => {
  const router = await import('@background/router');
  const config = deferred<any>(); mocks.config.mockReturnValueOnce(config.promise);
  const p = port(router); const pending = p.emit(req); p.close(); config.resolve({ maxTextLength: 5000 }); await pending;
  expect(mocks.stream).not.toHaveBeenCalled(); expect(mocks.setCache).not.toHaveBeenCalled(); expect(p.messages).toEqual([]);
});

it('continues a valid translation if cache read or write fails', async () => {
  const router = await import('@background/router');
  mocks.getCached.mockRejectedValueOnce(new Error('fixture read'));
  mocks.setCache.mockRejectedValueOnce(new Error('fixture write'));
  const p = port(router); await p.emit(req);
  expect(p.messages.at(-1)).toMatchObject({ type: 'stream-done', data: result });
  expect(mocks.count).toHaveBeenCalledOnce(); expect(mocks.count).toHaveBeenCalledWith(false);
});

it('bypasses even a matching cache during explicit retry', async () => {
  const router = await import('@background/router'); mocks.getCached.mockResolvedValue(result);
  const p = port(router); await p.emit({ ...req, bypassCache: true });
  expect(mocks.getCached).not.toHaveBeenCalled(); expect(mocks.stream).toHaveBeenCalledOnce();
  expect(p.messages.at(-1).type).toBe('stream-done');
});

it('keeps context, provider and mode in the cache lookup identity', async () => {
  const router = await import('@background/router'); const p = port(router); await p.emit(req);
  expect(mocks.getCached).toHaveBeenCalledWith('bank', 'zh-CN', expect.objectContaining({ mode: 'selection', context: 'Money bank', providerId: 'fixture', model: 'fixture' }));
  await router.handleMessage({ type: MessageType.TRANSLATE_PARAGRAPH, payload: { text: 'sentence', to: 'zh-CN', sessionId: 'identity', requestId: 'identity:0' } }, sender);
  expect(mocks.getCached).toHaveBeenLastCalledWith('sentence', 'zh-CN', expect.objectContaining({ mode: 'paragraph' }));
});

it('does not cache a failed generation and allows a real second attempt', async () => {
  const router = await import('@background/router'); mocks.stream.mockRejectedValueOnce(new Error('AI 返回内容为空'));
  const first = port(router); await first.emit(req);
  expect(first.messages.at(-1).type).toBe('stream-error'); expect(mocks.setCache).not.toHaveBeenCalled();
  const retry = port(router); await retry.emit({ ...req, bypassCache: true });
  expect(retry.messages.at(-1).type).toBe('stream-done'); expect(mocks.stream).toHaveBeenCalledTimes(2);
});

it('cancels only the requested immersive session on the same tab', async () => {
  const router = await import('@background/router');
  const waits: Array<{ resolve: (text: string) => void; signal: AbortSignal }> = [];
  mocks.paragraph.mockImplementation((_provider, _text, _to, signal: AbortSignal) => new Promise((resolve, reject) => {
    signal.addEventListener('abort', () => reject(signal.reason), { once: true }); waits.push({ resolve, signal });
  }));
  const a = router.handleMessage({ type: MessageType.TRANSLATE_PARAGRAPH, payload: { ...req, sessionId: 'session-a', requestId: 'session-a:0' } }, sender);
  const b = router.handleMessage({ type: MessageType.TRANSLATE_PARAGRAPH, payload: { ...req, sessionId: 'session-b', requestId: 'session-b:0' } }, sender);
  await vi.waitFor(() => expect(waits).toHaveLength(2));
  await router.handleMessage({ type: MessageType.CANCEL_TRANSLATE, payload: { sessionId: 'session-a' } }, sender);
  expect(waits[0].signal.aborted).toBe(true); expect(waits[1].signal.aborted).toBe(false);
  waits[1].resolve('有效译文');
  expect((await a).success).toBe(false); expect((await b).success).toBe(true);
  const late = await router.handleMessage({ type: MessageType.TRANSLATE_PARAGRAPH, payload: { ...req, sessionId: 'session-a', requestId: 'session-a:1' } }, sender);
  expect(late.success).toBe(false); expect(mocks.paragraph).toHaveBeenCalledTimes(2);
});

it('cancels a paragraph during preparation without contacting AI', async () => {
  const router = await import('@background/router'); const config = deferred<any>(); mocks.config.mockReturnValueOnce(config.promise);
  const pending = router.handleMessage({ type: MessageType.TRANSLATE_PARAGRAPH, payload: { ...req, sessionId: 'prepare', requestId: 'prepare:0' } }, sender);
  await router.handleMessage({ type: MessageType.CANCEL_TRANSLATE, payload: { sessionId: 'prepare' } }, sender);
  config.resolve({ maxTextLength: 5000 });
  expect((await pending).success).toBe(false); expect(mocks.paragraph).not.toHaveBeenCalled();
});

it('enforces configured selection limits and the paragraph hard limit', async () => {
  const router = await import('@background/router'); mocks.config.mockResolvedValue({ maxTextLength: 2 });
  const p = port(router); await p.emit(req); expect(p.messages.at(-1).type).toBe('stream-error');
  const oversized = await router.handleMessage({ type: MessageType.TRANSLATE_PARAGRAPH, payload: { text: 'a'.repeat(5001), to: 'zh-CN' } }, sender);
  expect(oversized.success).toBe(false); expect(mocks.stream).not.toHaveBeenCalled(); expect(mocks.paragraph).not.toHaveBeenCalled();
});

it('does not count a cache hit twice', async () => {
  const router = await import('@background/router'); mocks.getCached.mockResolvedValue(result);
  const p = port(router); await p.emit(req);
  expect(p.messages.at(-1).type).toBe('stream-cache-hit'); expect(mocks.count).toHaveBeenCalledOnce(); expect(mocks.count).toHaveBeenCalledWith(true);
});
