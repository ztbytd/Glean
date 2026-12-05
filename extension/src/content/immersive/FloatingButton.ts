import { PageTranslator } from './PageTranslator';
import { FLOATING_BUTTON_CSS } from './styles';
import type { QueueState } from './TranslationQueue';
import { GLEAN_ICON_DATA_URL } from '@shared/brand';

type UIState = 'idle' | 'running' | 'paused' | 'done';

export class FloatingButton {
  private shadow: ShadowRoot;
  private host: HTMLElement;
  private translator: PageTranslator | null = null;
  private targetLang: string;
  private uiState: UIState = 'idle';
  private activeTargetLang: string;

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
  }

  setTargetLang(lang: string): void {
    if (lang !== this.targetLang && this.translator) this.stopTranslation();
    this.targetLang = lang;
  }

  private buildDOM(): void {
    const style = document.createElement('style');
    style.textContent = FLOATING_BUTTON_CSS;
    this.shadow.appendChild(style);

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
    this.fabBtn.addEventListener('click', () => this.startTranslation());
    this.shadow.appendChild(this.fabBtn);

    // Control bar (hidden initially)
    this.controlBar = document.createElement('div');
    this.controlBar.className = 'glean-control-bar';
    this.controlBar.style.display = 'none';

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

    this.controlBar.appendChild(this.progressText);
    this.controlBar.appendChild(progressBarBg);
    this.controlBar.appendChild(this.actionBtn);
    this.controlBar.appendChild(this.closeBtn);
    this.shadow.appendChild(this.controlBar);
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
  }

  private renderState(): void {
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
