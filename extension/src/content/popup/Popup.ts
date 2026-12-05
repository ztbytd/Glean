import type { TranslationResult, StreamMessage, ThemeMode } from '@shared/types';
import { MessageType, STREAM_PORT_NAME } from '@shared/types';
import { MAX_TEXT_LENGTH } from '@shared/constants';
import { GLEAN_ICON_DATA_URL } from '@shared/brand';
import { renderPanel, renderStreamingText } from './TabTranslate';
import popupCSS from '../styles/popup.css?inline';

export class Popup {
  private shadow: ShadowRoot;
  private host: HTMLElement;
  private container!: HTMLElement;
  private contentEl!: HTMLElement;
  private statusEl!: HTMLElement;
  private visible = false;
  private dragging = false;
  private stopDrag: (() => void) | null = null;
  private requestId = 0;
  private showFrame: number | null = null;
  private fadeTimer: ReturnType<typeof setTimeout> | null = null;
  private result: TranslationResult | null = null;
  private loading = false;
  private error: string | null = null;
  private currentText = '';
  private currentContext?: string;
  private currentRect: DOMRect | null = null;
  private port: chrome.runtime.Port | null = null;
  private streamText = '';
  private targetLang = 'zh-CN';
  private maxTextLength = MAX_TEXT_LENGTH;
  private theme: ThemeMode = 'system';
  private media = window.matchMedia('(prefers-color-scheme: dark)');
  private saving = false;
  private saved = false;

  constructor() {
    this.host = document.createElement('glean-popup-host');
    this.shadow = this.host.attachShadow({ mode: 'closed' });
    document.body.appendChild(this.host);
    this.buildDOM();
    this.applyTheme();
    this.media.addEventListener('change', () => {
      if (this.theme === 'system') this.applyTheme();
    });
    window.addEventListener('resize', () => this.fitToViewport());
  }

  private buildDOM() {
    const style = document.createElement('style');
    style.textContent = popupCSS;
    this.shadow.appendChild(style);
    this.container = document.createElement('div');
    this.container.className = 'glean-popup';
    this.container.innerHTML = `
      <div class="glean-header">
        <div class="glean-header-left"><img class="glean-logo" src="${GLEAN_ICON_DATA_URL}" width="24" height="24" alt="" draggable="false" /><span class="glean-title">Glean 翻译</span></div>
        <div class="glean-header-actions">
          <button class="glean-btn-retry" data-action="retry" title="重新翻译（跳过缓存）" disabled>重新翻译</button>
          <button class="glean-btn-icon" data-action="bookmark" aria-label="收藏到生词本" title="收藏到生词本" disabled>&#9734;</button>
          <button class="glean-btn-icon" data-action="close" aria-label="关闭" title="关闭">&times;</button>
        </div>
      </div>
      <div class="glean-content"></div>
      <div class="glean-status" role="status" hidden></div>
    `;
    this.contentEl = this.container.querySelector('.glean-content')!;
    this.statusEl = this.container.querySelector('.glean-status')!;
    this.shadow.appendChild(this.container);
    this.container.querySelectorAll<HTMLButtonElement>('[data-action]').forEach((btn) => {
      btn.addEventListener('click', (event) => {
        event.stopPropagation();
        if (btn.dataset.action === 'close') this.forceHide();
        else if (btn.dataset.action === 'bookmark') void this.addToWordbook();
        else if (btn.dataset.action === 'retry' && !this.loading && this.currentRect) {
          void this.show(this.currentText, this.currentRect, this.currentContext, true);
        }
      });
    });
    this.container.addEventListener('wheel', (event) => {
      event.preventDefault();
      event.stopPropagation();
      this.contentEl.scrollTop += event.deltaY;
    }, { passive: false });
    this.container.addEventListener('mousedown', (event) => event.stopPropagation());
    this.container.addEventListener('mouseup', (event) => event.stopPropagation());

    const header = this.container.querySelector<HTMLElement>('.glean-header')!;
    header.style.cursor = 'grab';
    header.addEventListener('mousedown', (event: MouseEvent) => {
      if ((event.target as HTMLElement).closest('button')) return;
      event.preventDefault();
      this.stopDrag?.();
      this.dragging = true;
      header.style.cursor = 'grabbing';
      const offsetX = event.clientX - parseFloat(this.container.style.left || '0');
      const offsetY = event.clientY - parseFloat(this.container.style.top || '0');
      const move = (moveEvent: MouseEvent) => {
        if (!this.dragging) return;
        moveEvent.preventDefault();
        this.applyPosition(moveEvent.clientX - offsetX, moveEvent.clientY - offsetY);
      };
      const stop = () => {
        this.dragging = false;
        header.style.cursor = 'grab';
        window.removeEventListener('mousemove', move, true);
        window.removeEventListener('mouseup', stop, true);
        this.stopDrag = null;
      };
      this.stopDrag = stop;
      window.addEventListener('mousemove', move, true);
      window.addEventListener('mouseup', stop, true);
    });
  }

  private render() {
    this.contentEl.innerHTML = this.loading && this.streamText
      ? renderStreamingText(this.streamText, this.currentText, this.targetLang)
      : renderPanel(this.result, this.loading, this.error, this.targetLang);
    this.updateActions();
    this.fitToViewport();
  }

  private updateActions() {
    const bookmark = this.container.querySelector<HTMLButtonElement>('[data-action="bookmark"]')!;
    bookmark.disabled = this.loading || !!this.error || !this.result?.translation?.trim() || this.saving || this.saved;
    bookmark.textContent = this.saved ? '★' : '☆';
    bookmark.classList.toggle('active', this.saved);
    this.container.querySelector<HTMLButtonElement>('[data-action="retry"]')!.disabled = this.loading || !this.currentText;
  }

  private setStatus(message = '') {
    this.statusEl.textContent = message;
    this.statusEl.hidden = !message;
  }

  private clearVisualCallbacks() {
    if (this.showFrame !== null) cancelAnimationFrame(this.showFrame);
    if (this.fadeTimer !== null) clearTimeout(this.fadeTimer);
    this.showFrame = null;
    this.fadeTimer = null;
  }

  async show(text: string, rect: DOMRect, context?: string, bypassCache = false) {
    const id = ++this.requestId;
    this.clearVisualCallbacks();
    this.port?.disconnect();
    this.port = null;
    this.currentText = text.trim();
    this.currentContext = context;
    this.currentRect = rect;
    this.result = null;
    this.error = null;
    this.loading = true;
    this.streamText = '';
    this.saving = false;
    this.saved = false;
    this.setStatus();
    this.visible = true;
    this.render();
    this.positionNear(rect);
    this.showFrame = requestAnimationFrame(() => {
      this.showFrame = null;
      if (this.visible && this.requestId === id) this.container.classList.add('visible');
    });
    if (!this.currentText || this.currentText.length > this.maxTextLength) {
      this.fail(!this.currentText ? '请选择要翻译的文字' : `最多翻译 ${this.maxTextLength} 字符`);
      return;
    }
    this.requestTranslation(this.currentText, id, context, bypassCache);
  }

  forceHide() {
    this.visible = false;
    ++this.requestId;
    this.clearVisualCallbacks();
    this.stopDrag?.();
    this.container.classList.remove('visible');
    const port = this.port;
    this.port = null;
    this.loading = false;
    port?.disconnect();
  }

  isVisible() { return this.visible; }

  private fail(message: string) {
    this.loading = false;
    this.result = null;
    this.error = message;
    this.render();
  }

  private requestTranslation(text: string, id: number, context?: string, bypassCache = false) {
    try {
      if (!chrome.runtime?.id) throw new Error('插件已更新，请刷新页面后重试');
      const port = chrome.runtime.connect({ name: STREAM_PORT_NAME });
      this.port = port;
      let settled = false;
      port.onMessage.addListener((msg: StreamMessage) => {
        if (!this.visible || msg.requestId !== id || this.requestId !== id || settled) return;
        if (msg.type === 'stream-delta') {
          this.streamText += msg.text;
          this.render();
          this.contentEl.scrollTop = this.contentEl.scrollHeight;
          return;
        }
        settled = true;
        if (msg.type === 'stream-error') {
          this.fail(msg.error || '翻译失败，请重新翻译');
          return;
        }
        const result = msg.data;
        if (!result?.translation?.trim()) {
          this.fail('未返回译文，请重新翻译');
          return;
        }
        this.result = result;
        this.loading = false;
        const cursor = this.contentEl.querySelector('.glean-cursor');
        if (msg.type === 'stream-done' && cursor) {
          cursor.classList.add('glean-cursor-fadeout');
          this.updateActions();
          this.fadeTimer = setTimeout(() => {
            this.fadeTimer = null;
            if (this.visible && this.requestId === id) this.render();
          }, 300);
        } else {
          this.render();
        }
      });
      port.onDisconnect.addListener(() => {
        void chrome.runtime.lastError;
        if (this.port !== port) return;
        this.port = null;
        if (this.visible && this.requestId === id && !settled) {
          settled = true;
          this.fail('连接已断开，请重新翻译');
        }
      });
      port.postMessage({ type: 'stream-translate', payload: { text, to: this.targetLang, context, bypassCache }, requestId: id });
    } catch (err) {
      if (this.requestId !== id) return;
      const message = err instanceof Error ? err.message : '翻译失败';
      this.fail(message.includes('Extension context invalidated') ? '插件已更新，请刷新页面后重试' : message);
    }
  }

  private dimensions() {
    const viewportWidth = document.documentElement.clientWidth || window.innerWidth;
    const viewportHeight = document.documentElement.clientHeight || window.innerHeight;
    this.container.style.setProperty('--glean-viewport-width', `${viewportWidth}px`);
    this.container.style.setProperty('--glean-viewport-height', `${viewportHeight}px`);
    return {
      viewportWidth, viewportHeight,
      width: Math.min(this.container.offsetWidth || 420, Math.max(0, viewportWidth - 16)),
      height: Math.min(this.container.offsetHeight || 520, Math.max(0, viewportHeight - 16)),
    };
  }

  private applyPosition(left: number, top: number) {
    const { width, height, viewportWidth, viewportHeight } = this.dimensions();
    const margin = 8;
    this.container.style.left = `${Math.max(margin, Math.min(left, viewportWidth - width - margin))}px`;
    this.container.style.top = `${Math.max(margin, Math.min(top, viewportHeight - height - margin))}px`;
  }

  private positionNear(rect: DOMRect) {
    const { width, height, viewportHeight } = this.dimensions();
    const below = rect.bottom + 8;
    this.applyPosition(rect.left + rect.width / 2 - width / 2,
      below + height <= viewportHeight - 8 ? below : rect.top - height - 8);
  }

  private fitToViewport() {
    if (this.visible) this.applyPosition(parseFloat(this.container.style.left || '8'), parseFloat(this.container.style.top || '8'));
  }

  private async addToWordbook() {
    const result = this.result;
    if (!result?.translation?.trim() || this.loading || this.error || this.saving || this.saved) return;
    const id = this.requestId;
    this.saving = true;
    this.setStatus();
    this.updateActions();
    try {
      const response = await chrome.runtime.sendMessage({
        type: MessageType.ADD_WORD,
        payload: {
          word: result.original, translation: result.translation, phonetic: result.phonetic,
          context: this.currentContext, sourceURL: window.location.href, tags: [],
        },
      });
      if (this.requestId !== id || !this.visible) return;
      if (!response?.success) throw new Error(response?.error || '收藏失败，请重试');
      this.saved = true;
    } catch (err) {
      if (this.requestId === id && this.visible) this.setStatus(err instanceof Error ? err.message : '收藏失败，请重试');
    } finally {
      if (this.requestId === id && this.visible) {
        this.saving = false;
        this.updateActions();
        this.fitToViewport();
      }
    }
  }

  private applyTheme() {
    this.host.classList.toggle('dark', this.theme === 'dark' || (this.theme === 'system' && this.media.matches));
  }

  setConfig(options: { enableAnimation?: boolean; theme?: string; targetLang?: string; maxTextLength?: number }) {
    if (options.enableAnimation !== undefined) this.container.classList.toggle('no-animation', !options.enableAnimation);
    if (options.theme === 'dark' || options.theme === 'light' || options.theme === 'system') {
      this.theme = options.theme;
      this.applyTheme();
    }
    if (options.maxTextLength !== undefined) this.maxTextLength = Math.max(1, Math.min(MAX_TEXT_LENGTH, options.maxTextLength));
    if (options.targetLang && options.targetLang !== this.targetLang) {
      this.targetLang = options.targetLang;
      if (this.visible && this.currentRect) void this.show(this.currentText, this.currentRect, this.currentContext);
    }
  }
}
