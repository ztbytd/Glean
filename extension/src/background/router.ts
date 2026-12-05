import type { Message, MessageResponse, TranslationRequest, TranslationResult, ParagraphTranslationRequest, CacheIdentity,
  WordEntry, AIProvider, UserConfig, WordbookExportFormat, StreamTranslateRequest, StreamMessage } from '@shared/types';
import { MessageType } from '@shared/types';
import { MAX_TEXT_LENGTH, MAX_CONTEXT_LENGTH } from '@shared/constants';
import { getConfig, setConfig, getActiveProvider } from '@shared/config';
import { callAI, callAIStreaming, callAIParagraph, testConnection } from './ai';
import { throwIfAborted } from './transport';
import { getCached, setCache, clearAllCache } from './cache';
import { getStats, recordTranslation } from './stats';
import { addWord, removeWord, getAllWords, exportWords, getReviewWords, reviewWord } from './wordbook';

const activeSelections = new Map<number, AbortController>();
const paragraphSessions = new Map<string, Map<string, AbortController>>();
const cancelledSessions = new Set<string>();
let nextRequest = 0;
const sessionKey = (tabId: number, sessionId: string) => JSON.stringify([tabId, sessionId]);
const errorMessage = (error: unknown) => {
  const detail = error as { name?: string; message?: unknown } | null;
  return detail?.name === 'AbortError' ? '翻译已取消'
    : typeof detail?.message === 'string' ? detail.message : '翻译失败，请重试';
};

function selection(tabId: number): AbortController {
  activeSelections.get(tabId)?.abort();
  const controller = new AbortController();
  activeSelections.set(tabId, controller);
  return controller;
}

function cancel(tabId: number, payload: unknown): void {
  const sessionId = (payload as { sessionId?: unknown } | null)?.sessionId;
  if (sessionId === undefined) {
    activeSelections.get(tabId)?.abort();
    activeSelections.delete(tabId);
    return;
  }
  if (typeof sessionId !== 'string' || !sessionId || sessionId.length > 200) throw new Error('翻译会话格式无效');
  const key = sessionKey(tabId, sessionId);
  cancelledSessions.add(key);
  if (cancelledSessions.size > 256) cancelledSessions.delete(cancelledSessions.values().next().value!);
  paragraphSessions.get(key)?.forEach(controller => controller.abort());
  paragraphSessions.delete(key);
}

function validateRequest(payload: unknown, limit = MAX_TEXT_LENGTH): TranslationRequest {
  if (!payload || typeof payload !== 'object') throw new Error('翻译请求格式无效');
  const req = payload as TranslationRequest;
  if (typeof req.text !== 'string' || !req.text.trim()) throw new Error('待翻译文本不能为空');
  if (req.text.length > limit) throw new Error(`每次最多翻译 ${limit} 个字符`);
  if (typeof req.to !== 'string' || !/^[a-z]{2,3}(?:-[a-z0-9]{2,8})*$/i.test(req.to)) throw new Error('目标语言格式无效');
  if (req.context !== undefined && (typeof req.context !== 'string' || req.context.length > MAX_CONTEXT_LENGTH)) throw new Error('上下文格式或长度无效');
  if (req.bypassCache !== undefined && typeof req.bypassCache !== 'boolean') throw new Error('重试参数格式无效');
  return { ...req, text: req.text.trim() };
}

async function prepare(payload: unknown, mode: CacheIdentity['mode'], signal: AbortSignal) {
  let req = validateRequest(payload);
  throwIfAborted(signal);
  const config = await getConfig();
  throwIfAborted(signal);
  if (mode === 'selection') req = validateRequest(req, Math.max(1, Math.min(MAX_TEXT_LENGTH, config.maxTextLength || MAX_TEXT_LENGTH)));
  const provider = await getActiveProvider();
  throwIfAborted(signal);
  if (!provider) throw new Error('请先在设置中配置并激活 AI 接口');
  const identity: CacheIdentity = { mode, context: req.context, providerId: provider.id, baseURL: provider.baseURL, model: provider.model };
  let cached: TranslationResult | null = null;
  if (!req.bypassCache) {
    try { cached = await getCached(req.text, req.to, identity); }
    catch { console.warn('[Glean] 缓存读取失败，本次直接翻译'); }
  }
  throwIfAborted(signal);
  return { req, provider, identity, cached };
}

async function persist(req: TranslationRequest, result: TranslationResult, identity: CacheIdentity, signal: AbortSignal) {
  throwIfAborted(signal);
  try { await setCache(req.text, req.to, result, identity); }
  catch { console.warn('[Glean] 缓存写入失败，译文仍可使用'); }
  throwIfAborted(signal);
}

async function count(cacheHit: boolean) {
  try { await recordTranslation(cacheHit); }
  catch { console.warn('[Glean] 统计保存失败'); }
}

export async function handleMessage(message: Message, sender: chrome.runtime.MessageSender): Promise<MessageResponse> {
  const tabId = sender.tab?.id ?? 0;
  try {
    if (!message || typeof message !== 'object') throw new Error('消息格式无效');
    switch (message.type) {
      case MessageType.TRANSLATE: return await handleTranslate(message.payload, tabId);
      case MessageType.CANCEL_TRANSLATE: cancel(tabId, message.payload); return { success: true };
      case MessageType.TEST_CONNECTION: {
        const result = await testConnection(message.payload as AIProvider);
        return { success: result.ok, data: result, error: result.error };
      }
      case MessageType.ADD_WORD: return { success: true, data: await addWord(message.payload as Partial<WordEntry>) };
      case MessageType.REMOVE_WORD: await removeWord(message.payload as string); return { success: true };
      case MessageType.GET_WORDS: return { success: true, data: await getAllWords() };
      case MessageType.EXPORT_WORDS: return { success: true, data: await exportWords(message.payload as WordbookExportFormat) };
      case MessageType.GET_REVIEW_WORDS: return { success: true, data: await getReviewWords() };
      case MessageType.REVIEW_WORD: {
        const { id, quality } = message.payload as { id: string; quality: number };
        const updated = await reviewWord(id, quality);
        return updated ? { success: true, data: updated } : { success: false, error: '生词不存在' };
      }
      case MessageType.GET_CONFIG: return { success: true, data: await getConfig() };
      case MessageType.SET_CONFIG: return { success: true, data: await setConfig(message.payload as Partial<UserConfig>) };
      case MessageType.CLEAR_CACHE: await clearAllCache(); return { success: true };
      case MessageType.GET_STATS: return { success: true, data: await getStats() };
      case MessageType.TRANSLATE_PARAGRAPH: return await handleTranslateParagraph(message.payload, tabId);
      default: return { success: false, error: `Unknown message type: ${message.type}` };
    }
  } catch (error) { return { success: false, error: errorMessage(error) }; }
}

async function handleTranslate(payload: unknown, tabId: number): Promise<MessageResponse<TranslationResult>> {
  const controller = selection(tabId); // registered before any asynchronous preparation
  try {
    const { req, provider, identity, cached } = await prepare(payload, 'selection', controller.signal);
    if (cached) { await count(true); throwIfAborted(controller.signal); return { success: true, data: cached }; }
    const result = await callAI(provider, req.text, req.to, req.context, controller.signal);
    await persist(req, result, identity, controller.signal);
    await count(false);
    throwIfAborted(controller.signal);
    return { success: true, data: result };
  } finally {
    if (activeSelections.get(tabId) === controller) activeSelections.delete(tabId);
  }
}

async function handleTranslateParagraph(payload: unknown, tabId: number): Promise<MessageResponse<{ translation: string }>> {
  validateRequest(payload);
  const paragraph = payload as ParagraphTranslationRequest;
  for (const value of [paragraph.sessionId, paragraph.requestId]) {
    if (value !== undefined && (typeof value !== 'string' || !value || value.length > 200)) throw new Error('翻译会话格式无效');
  }
  const key = sessionKey(tabId, paragraph.sessionId ?? 'legacy');
  if (cancelledSessions.has(key)) throw new DOMException('翻译已取消', 'AbortError');
  const requestId = paragraph.requestId ?? String(++nextRequest);
  let requests = paragraphSessions.get(key);
  if (!requests) { requests = new Map(); paragraphSessions.set(key, requests); }
  requests.get(requestId)?.abort();
  const controller = new AbortController();
  requests.set(requestId, controller);
  try {
    const { req, provider, identity, cached } = await prepare(payload, 'paragraph', controller.signal);
    if (cached) { await count(true); throwIfAborted(controller.signal); return { success: true, data: { translation: cached.translation } }; }
    const translation = await callAIParagraph(provider, req.text, req.to, controller.signal);
    await persist(req, { original: req.text, translation, provider: provider.name, timestamp: Date.now() }, identity, controller.signal);
    await count(false);
    throwIfAborted(controller.signal);
    return { success: true, data: { translation } };
  } finally {
    if (requests.get(requestId) === controller) requests.delete(requestId);
    if (!requests.size && paragraphSessions.get(key) === requests) paragraphSessions.delete(key);
  }
}

function safeSend(port: chrome.runtime.Port, message: StreamMessage): void {
  try { port.postMessage(message); } catch { /* disconnected tab */ }
}

export function handleTranslatePort(port: chrome.runtime.Port): void {
  let current: AbortController | null = null;
  let closed = false;
  const tabId = port.sender?.tab?.id ?? 0;
  port.onDisconnect.addListener(() => { closed = true; current?.abort(); });
  port.onMessage.addListener(async (message: StreamTranslateRequest) => {
    if (closed || message?.type !== 'stream-translate') return;
    const requestId = Number.isSafeInteger(message.requestId) ? message.requestId : 0;
    current?.abort();
    const controller = selection(tabId);
    current = controller;
    try {
      if (!Number.isSafeInteger(message.requestId)) throw new Error('翻译请求编号无效');
      const { req, provider, identity, cached } = await prepare(message.payload, 'selection', controller.signal);
      if (cached) {
        await count(true);
        throwIfAborted(controller.signal);
        safeSend(port, { type: 'stream-cache-hit', data: cached, requestId });
        return;
      }
      const result = await callAIStreaming(provider, req.text, req.to, delta => {
        if (!closed && current === controller && !controller.signal.aborted) safeSend(port, { type: 'stream-delta', text: delta, requestId });
      }, req.context, controller.signal);
      await persist(req, result, identity, controller.signal);
      await count(false);
      throwIfAborted(controller.signal);
      if (!closed && current === controller) safeSend(port, { type: 'stream-done', data: result, requestId });
    } catch (error) {
      if (!closed && current === controller) safeSend(port, { type: 'stream-error', error: errorMessage(error), requestId });
    } finally {
      if (current === controller) current = null;
      if (activeSelections.get(tabId) === controller) activeSelections.delete(tabId);
    }
  });
}
