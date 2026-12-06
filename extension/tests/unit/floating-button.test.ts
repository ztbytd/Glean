import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FloatingButton } from '@content/immersive/FloatingButton';
import { MessageType } from '@shared/types';

const translators = vi.hoisted(() => [] as any[]);
vi.mock('@content/immersive/PageTranslator', () => ({
  PageTranslator: class {
    onProgress?: () => void;
    onStateChange?: (state: string) => void;
    start = vi.fn(async () => undefined);
    pause = vi.fn();
    resume = vi.fn();
    cancel = vi.fn();
    retryFailed = vi.fn(async () => undefined);
    getProgress = () => ({ current: 1, total: 3, succeeded: 1, failed: 0 });
    constructor() { translators.push(this); }
  },
}));

type Position = { x: number; y: number } | null;
type Parts = {
  widget: HTMLDivElement;
  fabBtn: HTMLButtonElement;
  hideBtn: HTMLButtonElement;
  controlBar: HTMLDivElement;
};
let sendMessage: ReturnType<typeof vi.fn>;
let cleanups: (() => void)[];
const flush = async () => { for (let i = 0; i < 16; i++) await Promise.resolve(); };

function pointer(target: EventTarget, type: string, x: number, y: number) {
  const event = new MouseEvent(type, { clientX: x, clientY: y, button: 0, buttons: type === 'pointerup' ? 0 : 1, bubbles: true, cancelable: true });
  Object.defineProperties(event, { pointerId: { value: 1 }, isPrimary: { value: true }, pointerType: { value: 'mouse' } });
  target.dispatchEvent(event);
}

function dimensions(width: number, height: number) {
  Object.defineProperties(window, { innerWidth: { configurable: true, value: width }, innerHeight: { configurable: true, value: height } });
}

function fixture(position: Position = null, visible = true) {
  const floating = new FloatingButton('zh-CN');
  const parts = floating as unknown as Parts;
  const width = () => parts.controlBar.style.display === 'none' ? 48 : 300;
  const bounds = () => new DOMRect(
    Number.parseFloat(parts.widget.style.left) || Math.max(8, innerWidth - width() - 32),
    Number.parseFloat(parts.widget.style.top) || Math.max(8, innerHeight - 48 - 32), width(), 48,
  );
  vi.spyOn(parts.widget, 'getBoundingClientRect').mockImplementation(bounds);
  vi.spyOn(parts.widget, 'offsetWidth', 'get').mockImplementation(width);
  vi.spyOn(parts.widget, 'offsetHeight', 'get').mockReturnValue(48);
  vi.spyOn(parts.fabBtn, 'getBoundingClientRect').mockImplementation(bounds);
  vi.spyOn(parts.controlBar, 'getBoundingClientRect').mockImplementation(() => new DOMRect(0, 0, 300, 48));
  floating.setConfig({ showFloatingButton: visible, floatingButtonPosition: position });
  const drag = async (dx: number, dy: number, cancel = false) => {
    const before = bounds();
    pointer(parts.fabBtn, 'pointerdown', before.left + 24, before.top + 24);
    pointer(document, 'pointermove', before.left + 24 + dx, before.top + 24 + dy);
    pointer(document, cancel ? 'pointercancel' : 'pointerup', before.left + 24 + dx, before.top + 24 + dy);
    await flush();
  };
  return { floating, ...parts, bounds, drag };
}

function configWrites() {
  return sendMessage.mock.calls.map(([message]) => message).filter(message => message.type === MessageType.SET_CONFIG);
}

beforeEach(() => {
  vi.useFakeTimers();
  dimensions(1000, 800);
  document.body.replaceChildren();
  translators.length = 0;
  cleanups = [];
  for (const target of [window, document]) {
    const original = target.addEventListener.bind(target);
    vi.spyOn(target, 'addEventListener').mockImplementation(((type: string, listener: EventListenerOrEventListenerObject, options?: AddEventListenerOptions | boolean) => {
      original(type, listener, options);
      cleanups.push(() => target.removeEventListener(type, listener, options));
    }) as typeof target.addEventListener);
  }
  sendMessage = vi.fn(async () => ({ success: true, data: {} }));
  vi.stubGlobal('chrome', { runtime: { sendMessage } });
});

afterEach(() => {
  for (const cleanup of cleanups) cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

describe('floating button movement and visibility', () => {
  it('hides and restores the widget from configuration without starting translation', () => {
    const f = fixture(null, false);
    expect(f.widget.style.display).toBe('none');
    f.floating.setConfig({ showFloatingButton: true, floatingButtonPosition: null });
    expect(f.widget.style.display).not.toBe('none');
    expect(f.fabBtn.style.display).not.toBe('none');
    expect(translators).toHaveLength(0);
  });

  it('persists a drag without translating, then allows a later normal click', async () => {
    const f = fixture();
    await f.drag(-300, -180);
    expect(configWrites()).toHaveLength(1);
    const position = configWrites()[0].payload.floatingButtonPosition;
    expect(position).toMatchObject({ x: expect.any(Number), y: expect.any(Number) });
    expect(position.x).toBeGreaterThanOrEqual(0); expect(position.x).toBeLessThanOrEqual(1);
    expect(position.y).toBeGreaterThanOrEqual(0); expect(position.y).toBeLessThanOrEqual(1);
    f.fabBtn.click();
    expect(translators).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(1000);
    f.fabBtn.click(); await flush();
    expect(translators).toHaveLength(1);
  });

  it('treats small pointer movement as a click and does not write a position', async () => {
    const f = fixture();
    await f.drag(-2, -1);
    f.fabBtn.click(); await flush();
    expect(configWrites()).toHaveLength(0);
    expect(translators).toHaveLength(1);
    expect(translators[0].start).toHaveBeenCalledWith('zh-CN');
  });

  it('keeps the dragged button within both sides of the viewport', async () => {
    const f = fixture();
    await f.drag(-2000, -2000);
    expect(f.bounds().left).toBeGreaterThanOrEqual(8);
    expect(f.bounds().top).toBeGreaterThanOrEqual(8);
    await f.drag(3000, 3000);
    expect(f.bounds().right).toBeLessThanOrEqual(innerWidth - 8);
    expect(f.bounds().bottom).toBeLessThanOrEqual(innerHeight - 8);
  });

  it('restores the stored position in another widget and adapts to a smaller window', async () => {
    const first = fixture(); await first.drag(-240, -180);
    const position = configWrites()[0].payload.floatingButtonPosition;
    const second = fixture(position);
    expect(second.bounds().left).toBeCloseTo(first.bounds().left, 0);
    expect(second.bounds().top).toBeCloseTo(first.bounds().top, 0);
    const writes = configWrites().length;
    dimensions(360, 300); window.dispatchEvent(new Event('resize')); await flush();
    expect(second.bounds().left).toBeGreaterThanOrEqual(8);
    expect(second.bounds().right).toBeLessThanOrEqual(352);
    expect(second.bounds().top).toBeGreaterThanOrEqual(8);
    expect(second.bounds().bottom).toBeLessThanOrEqual(292);
    expect(configWrites()).toHaveLength(writes);
  });

  it('cancels a pointer gesture without saving the draft position', async () => {
    const f = fixture(); const before = f.bounds();
    await f.drag(-180, -100, true);
    expect(configWrites()).toHaveLength(0);
    expect(f.bounds().left).toBeCloseTo(before.left, 0);
    expect(f.bounds().top).toBeCloseTo(before.top, 0);
    expect(translators).toHaveLength(0);
  });

  it('keeps the wider translation controls inside the viewport', async () => {
    dimensions(360, 300);
    const f = fixture({ x: 1, y: 1 });
    f.fabBtn.click(); await flush();
    expect(f.controlBar.style.display).not.toBe('none');
    expect(f.bounds().left).toBeGreaterThanOrEqual(8);
    expect(f.bounds().right).toBeLessThanOrEqual(352);
    expect(f.bounds().bottom).toBeLessThanOrEqual(292);
    expect(configWrites()).toHaveLength(0);
  });

  it('saves the quick hide action and remains hidden after state updates', async () => {
    const f = fixture();
    f.hideBtn.click(); await flush();
    expect(configWrites()).toEqual([expect.objectContaining({ payload: { showFloatingButton: false } })]);
    expect(f.widget.style.display).toBe('none');
    f.floating.setTargetLang('en');
    expect(f.widget.style.display).toBe('none');
  });

  it('keeps a running translation when hidden and restores its controls', async () => {
    const f = fixture(); f.fabBtn.click(); await flush();
    expect(translators).toHaveLength(1);
    f.floating.setConfig({ showFloatingButton: false, floatingButtonPosition: null });
    translators[0].onProgress?.(); translators[0].onStateChange?.('done');
    expect(f.widget.style.display).toBe('none');
    expect(translators[0].cancel).not.toHaveBeenCalled();
    f.floating.setConfig({ showFloatingButton: true, floatingButtonPosition: null });
    expect(f.widget.style.display).not.toBe('none');
    expect(f.controlBar.style.display).not.toBe('none');
  });

  it('keeps the button visible and reports a failed hide save', async () => {
    const f = fixture();
    sendMessage.mockResolvedValueOnce({ success: false, error: '暂时无法保存' });
    f.hideBtn.click(); await flush();
    expect(f.widget.style.display).not.toBe('none');
    const status = f.widget.querySelector<HTMLElement>('.glean-floating-status');
    expect(status?.textContent).toContain('隐藏失败');
    expect(status?.hidden).toBe(false);
    expect(f.hideBtn.disabled).toBe(false);
  });

  it('restores the saved position when a drag cannot be persisted', async () => {
    const f = fixture({ x: 0.6, y: 0.5 }); const before = f.bounds();
    sendMessage.mockResolvedValueOnce({ success: false, error: '位置未保存' });
    await f.drag(-160, -120);
    expect(f.bounds().left).toBeCloseTo(before.left, 0);
    expect(f.bounds().top).toBeCloseTo(before.top, 0);
    const status = f.widget.querySelector<HTMLElement>('.glean-floating-status');
    expect(status?.textContent).toContain('位置保存失败');
    expect(status?.hidden).toBe(false);
  });

  it('does not snap a drag back when an old configuration is received', async () => {
    const f = fixture(); const before = f.bounds();
    pointer(f.fabBtn, 'pointerdown', before.left + 24, before.top + 24);
    pointer(document, 'pointermove', before.left - 176, before.top - 96);
    const draft = f.bounds();
    f.floating.setConfig({ showFloatingButton: true, floatingButtonPosition: null });
    expect(f.bounds().left).toBe(draft.left);
    expect(f.bounds().top).toBe(draft.top);
    pointer(document, 'pointerup', before.left - 176, before.top - 96); await flush();
    expect(configWrites()).toHaveLength(1);
  });
});
