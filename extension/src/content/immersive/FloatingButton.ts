import { PageTranslator } from './PageTranslator';
import { FLOATING_BUTTON_CSS } from './styles';
import type { QueueState } from './TranslationQueue';
import { GLEAN_ICON_DATA_URL } from '@shared/brand';
import { sendMessage } from '@shared/messages';
import { MessageType, type UserConfig, type FloatingButtonPosition } from '@shared/types';

type UIState = 'idle' | 'running' | 'paused' | 'done';
type DragState = {
  id: number; x: number; y: number; left: number; top: number;
  moved: boolean; original: FloatingButtonPosition | null; handle: HTMLElement;
};

export class FloatingButton {
  private shadow: ShadowRoot;
  private host: HTMLElement;
  private translator: PageTranslator | null = null;
  private targetLang: string;
  private uiState: UIState = 'idle';
  private activeTargetLang: string;
  private widget!: HTMLDivElement;
  private hideBtn!: HTMLButtonElement;
  private statusEl!: HTMLDivElement;
  private enabled = true;
  private position: FloatingButtonPosition | null = null;
  private queuedPosition: FloatingButtonPosition | null | undefined;
  private queuedVisibility: boolean | undefined;
  private drag: DragState | null = null;
  private savingPosition = false;
  private hiding = false;
  private suppressClick = false;
  private clickTimer: ReturnType<typeof setTimeout> | undefined;

  // DOM elements
  private fabBtn!: HTMLButtonElement;
  private controlBar!: HTMLDivElement;
  private progressText!: HTMLSpanElement;
  private progressBarFill!: HTMLDivElement;
  private actionBtn!: HTMLButtonElement;
  private closeBtn!: HTMLButtonElement;

  constructor(targetLang: string) {
    this.targetLang = targetLang;
    this.activeTargetLang = targetLang;

    this.host = document.createElement('glean-immersive-host');
    this.shadow = this.host.attachShadow({ mode: 'closed' });
    document.body.appendChild(this.host);

    this.buildDOM();
    this.renderState();
    const resize = () => { this.cancelDrag(); this.positionWidget(); };
    window.addEventListener('resize', resize);
    window.visualViewport?.addEventListener('resize', resize);
    window.addEventListener('blur', () => this.cancelDrag());
  }

  setConfig(config: Pick<UserConfig, 'showFloatingButton' | 'floatingButtonPosition'>): void {
    const enabled = typeof config.showFloatingButton === 'boolean' ? config.showFloatingButton : true;
    const value = config.floatingButtonPosition;
    const position = value && Number.isFinite(value.x) && Number.isFinite(value.y) &&
      value.x >= 0 && value.x <= 1 && value.y >= 0 && value.y <= 1 ? { x: value.x, y: value.y } : null;
    if (this.hiding) this.queuedVisibility = enabled;
    this.enabled = enabled;
    if (this.drag || this.savingPosition) this.queuedPosition = position;
    else this.position = position;
    if (!enabled) this.cancelDrag();
    this.renderState();
  }

  private bounds() {
    const width = Math.max(1, window.innerWidth), height = Math.max(1, window.innerHeight);
    const rect = this.widget.getBoundingClientRect();
    const margin = Math.min(8, width / 2, height / 2);
    const widgetWidth = Math.min(rect.width || (this.uiState === 'idle' ? 48 : 300), width - margin * 2);
    const widgetHeight = Math.min(rect.height || 48, height - margin * 2);
    return { margin, width, height, widgetWidth, widgetHeight,
      maxLeft: Math.max(margin, width - widgetWidth - margin),
      maxTop: Math.max(margin, height - widgetHeight - margin) };
  }

  private place(left: number, top: number): void {
    const bounds = this.bounds();
    const x = Math.max(bounds.margin, Math.min(left, bounds.maxLeft));
    const y = Math.max(bounds.margin, Math.min(top, bounds.maxTop));
    Object.assign(this.widget.style, { left: `${x}px`, top: `${y}px`, right: 'auto', bottom: 'auto' });
    Object.assign(this.statusEl.style, {
      left: x < bounds.width / 2 ? '0' : 'auto', right: x < bounds.width / 2 ? 'auto' : '0',
      top: y < 64 ? 'calc(100% + 8px)' : 'auto', bottom: y < 64 ? 'auto' : 'calc(100% + 8px)',
    });
  }

  private positionWidget(): void {
    if (this.drag?.moved) return;
    const b = this.bounds();
    this.place(this.position ? b.margin + this.position.x * (b.maxLeft - b.margin) : b.width - b.widgetWidth - 32,
      this.position ? b.margin + this.position.y * (b.maxTop - b.margin) : b.height - b.widgetHeight - 32);
  }

  private beginDrag(event: PointerEvent): void {
    if (event.button !== 0 || event.isPrimary === false || this.drag || this.savingPosition || !this.enabled) return;
    const rect = this.widget.getBoundingClientRect();
    const handle = event.currentTarget as HTMLElement;
    this.drag = { id: event.pointerId, x: event.clientX, y: event.clientY,
      left: parseFloat(this.widget.style.left) || rect.left, top: parseFloat(this.widget.style.top) || rect.top,
      moved: false, original: this.position && { ...this.position }, handle };
    try { handle.setPointerCapture?.(event.pointerId); } catch { /* Pointer may already have ended. */ }
    window.addEventListener('pointermove', this.moveDrag, true);
    window.addEventListener('pointerup', this.endDrag, true);
    window.addEventListener('pointercancel', this.cancelPointer, true);
  }

  private moveDrag = (event: PointerEvent): void => {
    const drag = this.drag;
    if (!drag || drag.id !== event.pointerId) return;
    const dx = event.clientX - drag.x, dy = event.clientY - drag.y;
    if (!drag.moved && Math.hypot(dx, dy) < 5) return;
    drag.moved = true;
    event.preventDefault(); event.stopPropagation();
    this.widget.classList.add('is-dragging');
    this.place(drag.left + dx, drag.top + dy);
  };

  private detachDrag(): DragState | null {
    const drag = this.drag; this.drag = null;
    window.removeEventListener('pointermove', this.moveDrag, true);
    window.removeEventListener('pointerup', this.endDrag, true);
    window.removeEventListener('pointercancel', this.cancelPointer, true);
    this.widget.classList.remove('is-dragging');
    if (drag) try { drag.handle.releasePointerCapture?.(drag.id); } catch { /* Capture may already be released. */ }
    return drag;
  }

  private preventDragClick(): void {
    this.suppressClick = true;
    clearTimeout(this.clickTimer);
    this.clickTimer = setTimeout(() => { this.suppressClick = false; }, 0);
  }

  private endDrag = (event: PointerEvent): void => {
    if (!this.drag || event.pointerId !== this.drag.id) return;
    const drag = this.detachDrag()!;
    if (!drag.moved) {
      if (this.queuedPosition !== undefined) { this.position = this.queuedPosition; this.queuedPosition = undefined; this.positionWidget(); }
      return;
    }
    this.preventDragClick();
    const b = this.bounds();
    const left = parseFloat(this.widget.style.left), top = parseFloat(this.widget.style.top);
    const position = { x: b.maxLeft === b.margin ? 0 : (left - b.margin) / (b.maxLeft - b.margin),
      y: b.maxTop === b.margin ? 0 : (top - b.margin) / (b.maxTop - b.margin) };
    void this.savePosition(position, drag.original);
  };

  private cancelPointer = (event: PointerEvent): void => {
    if (this.drag?.id === event.pointerId) this.cancelDrag();
  };

  private cancelDrag(): void {
    const drag = this.detachDrag();
    if (!drag) return;
    if (drag.moved) this.preventDragClick();
    this.position = this.queuedPosition !== undefined ? this.queuedPosition : drag.original;
    this.queuedPosition = undefined;
    this.positionWidget();
  }

  private async savePosition(position: FloatingButtonPosition, previous: FloatingButtonPosition | null): Promise<void> {
    this.position = position; this.savingPosition = true; this.queuedPosition = undefined; this.statusEl.hidden = true;
    try {
      await sendMessage(MessageType.SET_CONFIG, { floatingButtonPosition: position });
      if (this.queuedPosition !== undefined) this.position = this.queuedPosition;
    } catch {
      this.position = this.queuedPosition !== undefined ? this.queuedPosition : previous;
      this.statusEl.textContent = '位置保存失败，请重试'; this.statusEl.hidden = false;
    } finally { this.savingPosition = false; this.queuedPosition = undefined; this.positionWidget(); }
  }

  private async hide(): Promise<void> {
    if (this.hiding) return;
    this.hiding = true; this.hideBtn.disabled = true; this.queuedVisibility = undefined; this.statusEl.hidden = true;
    try {
      await sendMessage(MessageType.SET_CONFIG, { showFloatingButton: false });
      this.enabled = this.queuedVisibility ?? false;
      this.cancelDrag(); this.renderState();
    } catch {
      this.statusEl.textContent = '隐藏失败，请重试'; this.statusEl.hidden = false;
    } finally { this.hiding = false; this.hideBtn.disabled = false; this.queuedVisibility = undefined; }
  }

  setTargetLang(lang: string): void {
    if (lang !== this.targetLang && this.translator) this.stopTranslation();
    this.targetLang = lang;
  }

  private buildDOM(): void {
    const style = document.createElement('style');
    style.textContent = FLOATING_BUTTON_CSS;
    this.shadow.appendChild(style);
    this.widget = document.createElement('div');
    this.widget.className = 'glean-floating-widget';
    this.shadow.appendChild(this.widget);
    this.statusEl = document.createElement('div');
    this.statusEl.className = 'glean-floating-status';
    this.statusEl.setAttribute('role', 'status');
    this.statusEl.hidden = true;
    this.widget.appendChild(this.statusEl);

    // FAB button
    this.fabBtn = document.createElement('button');
    this.fabBtn.className = 'glean-fab';
    const icon = document.createElement('img');
    icon.className = 'glean-fab-icon';
    icon.src = GLEAN_ICON_DATA_URL;
    icon.width = 40;
    icon.height = 40;
    icon.alt = '';
    icon.draggable = false;
    this.fabBtn.appendChild(icon);
    this.fabBtn.title = '沉浸式翻译';
    this.fabBtn.setAttribute('aria-label', '沉浸式翻译');
    this.fabBtn.addEventListener('pointerdown', event => this.beginDrag(event));
    this.fabBtn.addEventListener('lostpointercapture', () => this.cancelDrag());
    this.fabBtn.addEventListener('click', event => {
      if (this.suppressClick) { event.preventDefault(); event.stopPropagation(); this.suppressClick = false; return; }
      void this.startTranslation();
    });
    this.widget.appendChild(this.fabBtn);
    this.hideBtn = document.createElement('button');
    this.hideBtn.type = 'button'; this.hideBtn.className = 'glean-fab-hide';
    this.hideBtn.textContent = '×'; this.hideBtn.title = '隐藏悬浮图标';
    this.hideBtn.setAttribute('aria-label', '隐藏悬浮图标');
    this.hideBtn.addEventListener('click', () => { void this.hide(); });
    this.widget.appendChild(this.hideBtn);

    // Control bar (hidden initially)
    this.controlBar = document.createElement('div');
    this.controlBar.className = 'glean-control-bar';
    this.controlBar.style.display = 'none';
    const dragHandle = document.createElement('button');
    dragHandle.type = 'button'; dragHandle.className = 'glean-drag-handle'; dragHandle.textContent = '⠿';
    dragHandle.title = '拖动'; dragHandle.setAttribute('aria-label', '拖动翻译控制条');
    dragHandle.addEventListener('pointerdown', event => this.beginDrag(event));
    dragHandle.addEventListener('lostpointercapture', () => this.cancelDrag());
    dragHandle.addEventListener('keydown', event => {
      const offset = { ArrowLeft: [-16, 0], ArrowRight: [16, 0], ArrowUp: [0, -16], ArrowDown: [0, 16] }[event.key];
      if (!offset || this.savingPosition) return;
      event.preventDefault(); const previous = this.position;
      this.place(parseFloat(this.widget.style.left) + offset[0], parseFloat(this.widget.style.top) + offset[1]);
      const b = this.bounds();
      void this.savePosition({ x: b.maxLeft === b.margin ? 0 : (parseFloat(this.widget.style.left) - b.margin) / (b.maxLeft - b.margin),
        y: b.maxTop === b.margin ? 0 : (parseFloat(this.widget.style.top) - b.margin) / (b.maxTop - b.margin) }, previous);
    });

    this.progressText = document.createElement('span');
    this.progressText.className = 'glean-progress-text';

    const progressBarBg = document.createElement('div');
    progressBarBg.className = 'glean-progress-bar-bg';
    this.progressBarFill = document.createElement('div');
    this.progressBarFill.className = 'glean-progress-bar-fill';
    this.progressBarFill.style.width = '0%';
    progressBarBg.appendChild(this.progressBarFill);

    this.actionBtn = document.createElement('button');
    this.actionBtn.className = 'glean-ctrl-btn';
    this.actionBtn.addEventListener('click', () => this.handleAction());

    this.closeBtn = document.createElement('button');
    this.closeBtn.className = 'glean-ctrl-btn';
    this.closeBtn.textContent = '\u2715';
    this.closeBtn.title = '关闭';
    this.closeBtn.addEventListener('click', () => this.stopTranslation());

    this.controlBar.appendChild(dragHandle);
    this.controlBar.appendChild(this.progressText);
    this.controlBar.appendChild(progressBarBg);
    this.controlBar.appendChild(this.actionBtn);
    this.controlBar.appendChild(this.closeBtn);
    this.widget.appendChild(this.controlBar);
  }

  private async startTranslation(): Promise<void> {
    if (this.uiState === 'running' || this.uiState === 'paused') return;
    const translator = new PageTranslator();
    this.translator = translator;
    this.activeTargetLang = this.targetLang;

    translator.onProgress = () => {
      if (this.translator === translator) this.renderProgress();
    };

    translator.onStateChange = (state: QueueState) => {
      if (this.translator !== translator) return;
      this.uiState = state;
      this.renderState();
    };

    this.uiState = 'running';
    this.renderState();

    await translator.start(this.activeTargetLang);
  }

  private pauseTranslation(): void {
    this.translator?.pause();
  }

  private resumeTranslation(): void {
    this.translator?.resume();
  }

  private stopTranslation(): void {
    this.translator?.cancel();
    this.translator = null;
    this.uiState = 'idle';
    this.renderState();
  }

  private handleAction(): void {
    if (this.uiState === 'running') {
      this.pauseTranslation();
    } else if (this.uiState === 'paused') {
      this.resumeTranslation();
    } else if (this.uiState === 'done') {
      void this.translator?.retryFailed(this.activeTargetLang);
    }
  }

  private renderProgress(): void {
    const { current, total, succeeded, failed, error } = this.translator?.getProgress() ??
      { current: 0, total: 0, succeeded: 0, failed: 0 };
    const percent = total > 0 ? Math.round((current / total) * 100) : 0;
    this.progressBarFill.style.width = `${percent}%`;
    this.progressText.title = error || '';
    if (this.uiState === 'done' && total === 0) {
      this.progressText.textContent = '没有可翻译内容';
    } else {
      const label = this.uiState === 'paused' ? '已暂停' : this.uiState === 'done' ? (failed ? '已译' : '完成') : '翻译中';
      this.progressText.textContent = `${label} ${succeeded}/${total}${failed ? ` · 失败 ${failed}` : ''}`;
    }
    if (this.uiState === 'done') this.actionBtn.style.display = failed ? '' : 'none';
    this.positionWidget();
  }

  private renderState(): void {
    this.widget.style.display = this.enabled ? 'flex' : 'none';
    this.hideBtn.hidden = this.uiState !== 'idle';
    switch (this.uiState) {
      case 'idle':
        this.fabBtn.style.display = 'flex';
        this.controlBar.style.display = 'none';
        break;

      case 'running':
        this.fabBtn.style.display = 'none';
        this.controlBar.style.display = 'flex';
        this.actionBtn.textContent = '\u23F8'; // ⏸
        this.actionBtn.title = '暂停';
        this.actionBtn.style.display = '';
        break;

      case 'paused': {
        this.fabBtn.style.display = 'none';
        this.controlBar.style.display = 'flex';
        this.actionBtn.textContent = '\u25B6'; // ▶
        this.actionBtn.title = '恢复';
        this.actionBtn.style.display = '';
        break;
      }

      case 'done': {
        this.fabBtn.style.display = 'none';
        this.controlBar.style.display = 'flex';
        this.actionBtn.textContent = '重试';
        this.actionBtn.title = '重试失败段落（跳过缓存）';
        break;
      }
    }
    this.renderProgress();
  }
}
