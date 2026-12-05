import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Popup } from '@content/popup/Popup';
import { PageTranslator } from '@content/immersive/PageTranslator';
import { TranslationQueue, type TextBlock } from '@content/immersive/TranslationQueue';
import { FloatingButton } from '@content/immersive/FloatingButton';
import { extractSelectionContext } from '@content/selection';
import { renderPanel, renderStreamingText } from '@content/popup/TabTranslate';
import { MessageType } from '@shared/types';
const popupCSS = readFileSync(resolve('src/content/styles/popup.css'), 'utf8');

type Listener = (message: any) => void;
class MockPort {
  messages: any[] = [];
  listeners: Listener[] = [];
  disconnectListeners: (() => void)[] = [];
  onMessage = { addListener: (listener: Listener) => this.listeners.push(listener) };
  onDisconnect = { addListener: (listener: () => void) => this.disconnectListeners.push(listener) };
  postMessage = (message: any) => this.messages.push(message);
  disconnect = vi.fn(() => this.disconnectListeners.forEach(listener => listener()));
  emit(message: any) {
    this.listeners.forEach(listener => listener({ requestId: this.messages[0].requestId, ...message }));
  }
}

let ports: MockPort[];
let sendMessage: ReturnType<typeof vi.fn>;
let frames: Map<number, FrameRequestCallback>;
let nextFrame: number;
let media: { matches: boolean; addEventListener: ReturnType<typeof vi.fn> };
const popups: Popup[] = [];
const result = (original = 'alpha', translation = '译文') => ({ original, translation, provider: 'mock', timestamp: 1 });
const rect = () => new DOMRect(100, 100, 20, 20);
const popupParts = (popup: Popup) => popup as any;
const makePopup = () => { const popup = new Popup(); popups.push(popup); return popup; };
const flushFrames = () => { const pending = [...frames.values()]; frames.clear(); pending.forEach(callback => callback(1)); };
const flush = async () => { for (let i = 0; i < 12; i++) await Promise.resolve(); };
const deferred = <T>() => {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
};

beforeEach(() => {
  vi.useFakeTimers();
  document.body.innerHTML = '<p>Hello world</p>';
  document.head.innerHTML = '';
  ports = []; frames = new Map(); nextFrame = 0;
  media = { matches: false, addEventListener: vi.fn() };
  vi.stubGlobal('matchMedia', () => media);
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => { frames.set(++nextFrame, callback); return nextFrame; });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => frames.delete(id));
  vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function () {
    return getComputedStyle(this).display === 'contents' ? 0 : 100;
  });
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function () {
    return getComputedStyle(this).display === 'contents' ? 0 : 20;
  });
  sendMessage = vi.fn(async () => ({ success: true, data: { translation: '译文' } }));
  vi.stubGlobal('chrome', { runtime: { id: 'fixture', sendMessage, connect: () => {
    const port = new MockPort(); ports.push(port); return port;
  } } });
});

afterEach(() => {
  popups.splice(0).forEach(popup => popup.forceHide());
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('selection popup', () => {
  it('keeps disabled-animation popups hidden until shown and hides them on close', async () => {
    const popup = makePopup(); popup.setConfig({ enableAnimation: false });
    const style = document.createElement('style'); style.textContent = popupCSS; document.head.append(style);
    const probe = document.createElement('div'); document.body.append(probe);
    const sync = () => { probe.className = popupParts(popup).container.className; return getComputedStyle(probe); };
    expect(sync().opacity).toBe('0');
    await popup.show('alpha', rect()); flushFrames();
    expect(sync().opacity).toBe('1');
    popup.forceHide();
    expect(sync().opacity).toBe('0');
    expect(sync().pointerEvents).toBe('none');
  });

  it('does not reopen after a pending frame or accept an old response', async () => {
    const popup = makePopup();
    await popup.show('alpha', rect()); const old = ports[0]; popup.forceHide(); flushFrames();
    old.emit({ type: 'stream-done', data: result() });
    expect(popupParts(popup).container.classList.contains('visible')).toBe(false);
    await popup.show('beta', rect()); old.emit({ type: 'stream-delta', text: '过时' });
    expect(popupParts(popup).contentEl.textContent).not.toContain('过时');
  });

  it('preserves a new streaming result after the previous fade delay', async () => {
    const popup = makePopup(); await popup.show('alpha', rect());
    ports[0].emit({ type: 'stream-delta', text: '甲' });
    ports[0].emit({ type: 'stream-done', data: result('alpha', '甲') });
    await popup.show('beta', rect()); ports[1].emit({ type: 'stream-delta', text: '乙' });
    vi.advanceTimersByTime(300);
    expect(popupParts(popup).contentEl.textContent).toContain('乙');
  });

  it('reports unexpected disconnection and retries with cache bypass', async () => {
    const popup = makePopup(); await popup.show('alpha', rect());
    ports[0].disconnect();
    const p = popupParts(popup);
    expect(p.contentEl.textContent).toContain('连接已断开');
    expect(p.contentEl.querySelector('.glean-spinner')).toBeNull();
    const retry = p.container.querySelector('[data-action="retry"]') as HTMLButtonElement;
    expect(retry.disabled).toBe(false); retry.click();
    expect(ports[1].messages[0].payload).toMatchObject({ text: 'alpha', bypassCache: true });
    expect(retry.disabled).toBe(true);
    expect(p.container.querySelector('[data-action="bookmark"]').disabled).toBe(true);
  });

  it('allows retranslation of successful and empty cached results', async () => {
    const popup = makePopup(); await popup.show('alpha', rect());
    ports[0].emit({ type: 'stream-cache-hit', data: result() });
    popupParts(popup).container.querySelector('[data-action="retry"]').click();
    expect(ports[1].messages[0].payload.bypassCache).toBe(true);
    ports[1].emit({ type: 'stream-done', data: result('alpha', '  ') });
    const p = popupParts(popup);
    expect(p.contentEl.textContent).toContain('未返回译文');
    expect(p.container.querySelector('[data-action="bookmark"]').disabled).toBe(true);
    expect(p.container.querySelector('[data-action="retry"]').disabled).toBe(false);
  });

  it('requires confirmed storage success and makes failed saves retryable', async () => {
    const popup = makePopup(); await popup.show('alpha', rect());
    ports[0].emit({ type: 'stream-done', data: result() });
    sendMessage.mockResolvedValueOnce({ success: false, error: '存储已满' });
    await popupParts(popup).addToWordbook();
    const bookmark = popupParts(popup).container.querySelector('[data-action="bookmark"]');
    expect(bookmark.classList.contains('active')).toBe(false);
    expect(bookmark.disabled).toBe(false);
    expect(popupParts(popup).statusEl.textContent).toContain('存储已满');
    sendMessage.mockResolvedValueOnce({ success: true });
    await popupParts(popup).addToWordbook();
    expect(bookmark.classList.contains('active')).toBe(true);
  });

  it('never marks a different word saved when an earlier save finishes', async () => {
    const popup = makePopup(); await popup.show('alpha', rect());
    ports[0].emit({ type: 'stream-done', data: result() });
    const save = deferred<any>(); sendMessage.mockReturnValueOnce(save.promise);
    const pending = popupParts(popup).addToWordbook();
    await popup.show('beta', rect()); ports[1].emit({ type: 'stream-done', data: result('beta') });
    save.resolve({ success: true }); await pending;
    const bookmark = popupParts(popup).container.querySelector('[data-action="bookmark"]');
    expect(bookmark.classList.contains('active')).toBe(false);
    expect(bookmark.disabled).toBe(false);
  });

  it('applies system changes only in system mode', () => {
    const popup = makePopup(); const p = popupParts(popup);
    const changed = media.addEventListener.mock.calls[0][1];
    popup.setConfig({ theme: 'dark' }); expect(p.host.classList.contains('dark')).toBe(true);
    popup.setConfig({ theme: 'system' }); expect(p.host.classList.contains('dark')).toBe(false);
    popup.setConfig({ theme: 'light' }); media.matches = true; changed();
    expect(p.host.classList.contains('dark')).toBe(false);
    popup.setConfig({ theme: 'system' }); expect(p.host.classList.contains('dark')).toBe(true);
  });

  it('respects configured length before opening a request', async () => {
    const popup = makePopup(); popup.setConfig({ maxTextLength: 4 });
    await popup.show('alpha', rect());
    expect(ports).toHaveLength(0);
    expect(popupParts(popup).contentEl.textContent).toContain('4 字符');
  });

  it('keeps resized and dragged positions in viewport bounds', async () => {
    const popup = makePopup();
    vi.stubGlobal('innerWidth', 360); vi.stubGlobal('innerHeight', 220);
    await popup.show('alpha', new DOMRect(350, 210, 10, 10));
    const p = popupParts(popup);
    expect(parseFloat(p.container.style.left)).toBeGreaterThanOrEqual(8);
    expect(parseFloat(p.container.style.top)).toBeGreaterThanOrEqual(8);
    p.applyPosition(-100, 1000);
    expect(parseFloat(p.container.style.left)).toBe(8);
    expect(parseFloat(p.container.style.top)).toBeLessThanOrEqual(192);
  });

  it('excludes scrollbar space from popup sizing and positioning', async () => {
    vi.stubGlobal('innerWidth', 360); vi.stubGlobal('innerHeight', 220);
    Object.defineProperty(document.documentElement, 'clientWidth', { configurable: true, value: 345 });
    Object.defineProperty(document.documentElement, 'clientHeight', { configurable: true, value: 205 });
    try {
    const popup = makePopup(); const p = popupParts(popup);
    Object.defineProperty(p.container, 'offsetWidth', { configurable: true, get: () =>
      Math.min(420, parseFloat(p.container.style.getPropertyValue('--glean-viewport-width')) - 16) });
    await popup.show('alpha', new DOMRect(350, 210, 10, 10));
    const assertBounds = () => {
      const left = parseFloat(p.container.style.left);
      expect(left).toBeGreaterThanOrEqual(8);
      expect(left + p.container.offsetWidth).toBeLessThanOrEqual(337);
    };
    expect(p.container.style.getPropertyValue('--glean-viewport-width')).toBe('345px');
    expect(p.container.style.getPropertyValue('--glean-viewport-height')).toBe('205px');
    expect(popupCSS).toContain('max-width: calc(var(--glean-viewport-width, 100vw) - 16px)');
    assertBounds(); p.applyPosition(1000, 1000); assertBounds();
    } finally {
      delete (document.documentElement as any).clientWidth;
      delete (document.documentElement as any).clientHeight;
    }
  });

  it('switches language without mixing the previous stream', async () => {
    const popup = makePopup(); await popup.show('alpha', rect());
    popup.setConfig({ targetLang: 'ja' });
    ports[0].emit({ type: 'stream-done', data: result('alpha', '旧') });
    expect(ports[1].messages[0].payload.to).toBe('ja');
    expect(popupParts(popup).contentEl.textContent).not.toContain('旧');
  });
});

describe('immersive translation', () => {
  it('preserves whitespace, skips editors and skipped controls, and traverses display:contents', async () => {
    document.body.innerHTML = '<div contenteditable="true"><p>Private draft</p></div><div style="display:contents"><p><span>Hello </span><span>world</span></p></div><main>Before <button>Delete record</button><p>Another paragraph</p></main>';
    const editorHTML = document.querySelector('[contenteditable]')!.innerHTML;
    const translator = new PageTranslator(); await translator.start('zh-CN');
    const texts = sendMessage.mock.calls.filter(([m]) => m.type === MessageType.TRANSLATE_PARAGRAPH).map(([m]) => m.payload.text);
    expect(texts).toContain('Hello world');
    expect(texts.some(text => text.includes('Private draft') || text.includes('Delete record'))).toBe(false);
    expect(document.querySelector('[contenteditable]')!.innerHTML).toBe(editorHTML);
    expect(document.querySelector('[style] p .glean-immersive-translation')).toBeNull();
    expect(translator.getProgress()).toMatchObject({ total: 3, succeeded: 3, failed: 0 });
  });

  it('inserts table translations inside cells and restores the original markup on cancel', async () => {
    document.body.innerHTML = '<table><tbody><tr><td>First column</td><th>Second column</th></tr></tbody></table>';
    const original = document.body.innerHTML;
    const translator = new PageTranslator(); await translator.start('zh-CN');
    expect(Array.from(document.querySelector('tr')!.children).map(el => el.tagName)).toEqual(['TD', 'TH']);
    expect(document.querySelector('td > .glean-immersive-translation')?.textContent).toBe('译文');
    translator.cancel(); expect(document.body.innerHTML).toBe(original);
    expect(document.querySelector('#glean-immersive-style')).toBeNull();
  });

  it('reports failed/empty responses and retries only failed paragraphs with cache bypass', async () => {
    document.body.innerHTML = '<p>First paragraph</p><p>Second paragraph</p><p>Third paragraph</p>';
    sendMessage.mockImplementation(async (m: any) => ({ success: true, data: { translation: m.payload.text.startsWith('First') ? '成功' : '' } }));
    const translator = new PageTranslator(); await translator.start('zh-CN');
    expect(translator.getProgress()).toMatchObject({ current: 3, total: 3, succeeded: 1, failed: 2, error: '未返回译文' });
    const firstTranslation = document.querySelector('.glean-immersive-translation');
    sendMessage.mockResolvedValue({ success: true, data: { translation: '重试成功' } });
    await translator.retryFailed('zh-CN');
    const retryMessages = sendMessage.mock.calls.slice(3).map(([m]) => m);
    expect(retryMessages).toHaveLength(2);
    expect(retryMessages.every(m => m.payload.bypassCache)).toBe(true);
    expect(retryMessages.every(m => !m.payload.text.startsWith('First'))).toBe(true);
    expect(document.querySelector('.glean-immersive-translation')).toBe(firstTranslation);
    expect(translator.getProgress()).toMatchObject({ succeeded: 3, failed: 0, current: 3 });
  });

  it('cancels the same backend session and suppresses late success and errors', async () => {
    const pending = deferred<any>();
    sendMessage.mockImplementation((m: any) => m.type === MessageType.CANCEL_TRANSLATE ? Promise.resolve({ success: true }) : pending.promise);
    const translator = new PageTranslator(); const run = translator.start('zh-CN');
    const sessionId = sendMessage.mock.calls[0][0].payload.sessionId;
    translator.cancel();
    expect(sendMessage).toHaveBeenCalledWith({ type: MessageType.CANCEL_TRANSLATE, payload: { sessionId } });
    pending.resolve({ success: true, data: { translation: '迟到' } }); await run;
    expect(document.querySelector('.glean-immersive-translation')).toBeNull();
    expect(translator.getProgress().current).toBe(0);
    const queue = new TranslationQueue(); queue.setBlocks([{ element: document.querySelector('p')!, text: 'Hello world', translationNode: null }]);
    const rejected = deferred<any>(); sendMessage.mockImplementation((m: any) => m.type === MessageType.CANCEL_TRANSLATE ? Promise.resolve({ success: true }) : rejected.promise);
    const progress = vi.fn(); queue.onProgress = progress;
    const oldRun = queue.start('zh-CN'); queue.cancel(); const calls = progress.mock.calls.length;
    rejected.reject(new Error('closed')); await oldRun;
    expect(progress).toHaveBeenCalledTimes(calls);
  });

  it('does not inject a stale translation into changed page text', async () => {
    const pending = deferred<any>(); sendMessage.mockReturnValue(pending.promise);
    const translator = new PageTranslator(); const run = translator.start('zh-CN');
    document.querySelector('p')!.textContent = 'Different page text';
    pending.resolve({ success: true, data: { translation: '旧译文' } }); await run;
    expect(document.querySelector('.glean-immersive-translation')).toBeNull();
    expect(translator.getProgress()).toMatchObject({ failed: 1, error: '页面内容已变化' });
  });

  it('splits long paragraphs within the hard limit and recombines their translations', async () => {
    document.querySelector('p')!.textContent = 'x'.repeat(5000) + ' ' + 'y'.repeat(1000);
    sendMessage.mockImplementation(async (m: any) => ({ success: true, data: { translation: m.payload.text.trim()[0] } }));
    const translator = new PageTranslator(); await translator.start('zh-CN');
    const requests = sendMessage.mock.calls.map(([m]) => m);
    expect(requests).toHaveLength(2);
    expect(requests.every(m => m.payload.text.length <= 5000)).toBe(true);
    expect(requests.map(m => m.payload.text).join('')).toBe(document.querySelector('p')!.textContent);
    expect(new Set(requests.map(m => m.payload.requestId)).size).toBe(2);
    expect(document.querySelector('.glean-immersive-translation')!.textContent).toBe('xy');
    expect(translator.getProgress()).toMatchObject({ succeeded: 1, total: 1 });
  });

  it('finishes empty pages and exposes failed work for retry in the floating controls', async () => {
    document.body.innerHTML = '<p>12345</p>';
    const empty = new FloatingButton('zh-CN') as any; await empty.startTranslation();
    expect(empty.progressText.textContent).toBe('没有可翻译内容');
    expect(empty.actionBtn.style.display).toBe('none');
    empty.stopTranslation();
    document.body.innerHTML = '<p>Hello world</p>';
    sendMessage.mockResolvedValue({ success: false, error: '接口未配置' });
    const failed = new FloatingButton('zh-CN') as any; await failed.startTranslation();
    expect(failed.progressText.textContent).toContain('已译 0/1 · 失败 1');
    expect(failed.progressText.title).toBe('接口未配置');
    expect(failed.actionBtn.textContent).toBe('重试');
    expect(failed.actionBtn.style.display).not.toBe('none');
    sendMessage.mockResolvedValue({ success: true, data: { translation: '成功' } });
    failed.actionBtn.click(); await flush();
    expect(failed.progressText.textContent).toBe('完成 1/1');
    failed.stopTranslation();
  });

  it('omits empty intermediate chunks while preserving the original paragraph', async () => {
    const original = 'Hello' + ' '.repeat(15000) + 'world';
    const paragraph = document.querySelector('p')!;
    paragraph.textContent = original;
    sendMessage.mockImplementation(async (message: any) => {
      const text = message.payload.text;
      return text.trim()
        ? { success: true, data: { translation: text.trim() } }
        : { success: false, error: '文字不能为空' };
    });
    const translator = new PageTranslator(); await translator.start('zh-CN');
    const requests = sendMessage.mock.calls.map(([message]) => message);
    expect(requests).toHaveLength(2);
    expect(requests.every(message => message.payload.text.trim() && message.payload.text.length <= 5000)).toBe(true);
    expect(paragraph.textContent).toBe(original);
    expect(document.querySelector('.glean-immersive-translation')!.textContent).toBe('Helloworld');
    expect(translator.getProgress()).toMatchObject({ current: 1, total: 1, succeeded: 1, failed: 0 });
  });

  it('pauses before dispatching another chunk of a long paragraph', async () => {
    document.querySelector('p')!.textContent = 'x'.repeat(6000);
    const first = deferred<any>();
    sendMessage.mockReturnValueOnce(first.promise).mockResolvedValue({ success: true, data: { translation: '后段' } });
    const translator = new PageTranslator(); const run = translator.start('zh-CN');
    translator.pause(); first.resolve({ success: true, data: { translation: '前段' } }); await flush();
    expect(sendMessage).toHaveBeenCalledTimes(1);
    translator.resume(); await run;
    expect(sendMessage).toHaveBeenCalledTimes(2);
    expect(translator.getProgress()).toMatchObject({ succeeded: 1, failed: 0 });
  });

  it('retains progress when paused and resumed and stops scheduling while paused', async () => {
    document.body.innerHTML = Array.from({ length: 6 }, (_, index) => '<p>Paragraph ' + index + '</p>').join('');
    const pending = Array.from({ length: 6 }, () => deferred<any>());
    let count = 0;
    sendMessage.mockImplementation((m: any) => m.type === MessageType.CANCEL_TRANSLATE ? Promise.resolve({ success: true }) : pending[count++].promise);
    const floating = new FloatingButton('zh-CN') as any; const run = floating.startTranslation();
    expect(count).toBe(5);
    floating.pauseTranslation();
    pending[0].resolve({ success: true, data: { translation: '成功' } }); await flush();
    expect(count).toBe(5);
    floating.resumeTranslation();
    expect(floating.progressText.textContent).toContain('1/6');
    await flush(); expect(count).toBe(6);
    for (const item of pending.slice(1)) item.resolve({ success: true, data: { translation: '成功' } });
    await run; expect(floating.progressText.textContent).toBe('完成 6/6');
    floating.stopTranslation();
  });
});

describe('selection context and rendering', () => {
  it.each(['bæŋk', '/bæŋk/', ' //bæŋk// '])('shows one pair of phonetic slashes for %j in normal and streaming output', phonetic => {
    const host = document.createElement('div');
    host.innerHTML = renderPanel({ ...result('bank'), phonetic }, false, null);
    expect(host.querySelector('.glean-phonetic')!.textContent).toBe('/bæŋk/');
    host.innerHTML = renderStreamingText('银行\n---phonetic---\n' + phonetic, 'bank');
    expect(host.querySelector('.glean-phonetic')!.textContent).toBe('/bæŋk/');
    expect(host.querySelector('.glean-phonetic .glean-cursor')).not.toBeNull();
  });

  it('uses the selected occurrence and keeps it within a long context window', () => {
    document.body.innerHTML = '<p>I deposited money at the bank. I sat on the river <span>bank</span>.</p>';
    const range = document.createRange(); range.selectNodeContents(document.querySelector('span')!);
    expect(extractSelectionContext(range)).toBe('I sat on the river bank');
    document.body.innerHTML = '<p>' + 'long '.repeat(80) + '<span>bank</span>' + ' tail'.repeat(80) + '</p>';
    range.selectNodeContents(document.querySelector('span')!);
    const context = extractSelectionContext(range)!;
    expect(context.length).toBeLessThanOrEqual(200); expect(context).toContain('bank');
  });

  it('keeps untrusted text inert and uses shared sentence classification', () => {
    const malicious = '<img src=x onerror=alert(1)>';
    const host = document.createElement('div');
    host.innerHTML = renderPanel(result(malicious, malicious), false, null);
    expect(host.querySelector('img')).toBeNull();
    expect(host.textContent).toContain(malicious);
    host.innerHTML = renderStreamingText(malicious, 'Good morning.');
    expect(host.querySelector('img')).toBeNull();
    expect(renderPanel({ ...result('你好。'), explanation: '说明' }, false, null)).toContain('语法解析');
  });
});
