import { MessageType } from '@shared/types';
import { MAX_TEXT_LENGTH } from '@shared/constants';

export interface TextBlock {
  element: HTMLElement;
  text: string;
  translationNode: HTMLElement | null;
}

export type QueueState = 'idle' | 'running' | 'paused' | 'done';
export interface TranslationProgress {
  current: number;
  total: number;
  succeeded: number;
  failed: number;
  error?: string;
}

export class TranslationQueue {
  private blocks: TextBlock[] = [];
  private failedBlocks: TextBlock[] = [];
  private state: QueueState = 'idle';
  private completedCount = 0;
  private succeededCount = 0;
  private lastError?: string;
  private pausePromise: Promise<void> | null = null;
  private pauseResolve: (() => void) | null = null;
  private generation = 0;
  private sessionId: string | null = null;

  onTranslated: ((block: TextBlock, translation: string) => boolean | void) | null = null;
  onProgress: ((current: number, total: number) => void) | null = null;
  onStateChange: ((state: QueueState) => void) | null = null;

  getState(): QueueState { return this.state; }

  getProgress(): TranslationProgress {
    return {
      current: this.completedCount, total: this.blocks.length,
      succeeded: this.succeededCount, failed: this.failedBlocks.length, error: this.lastError,
    };
  }

  setBlocks(blocks: TextBlock[]): void {
    this.blocks = blocks;
    this.failedBlocks = [];
    this.completedCount = 0;
    this.succeededCount = 0;
    this.lastError = undefined;
  }

  async start(targetLang: string): Promise<void> {
    await this.run(this.blocks, targetLang, false);
  }

  async retryFailed(targetLang: string): Promise<void> {
    if (this.state !== 'done' || this.failedBlocks.length === 0) return;
    await this.run([...this.failedBlocks], targetLang, true);
  }

  private async run(pending: TextBlock[], targetLang: string, retry: boolean): Promise<void> {
    this.stopSession();
    const generation = ++this.generation;
    const sessionId = crypto.randomUUID();
    this.sessionId = sessionId;
    this.failedBlocks = [];
    this.lastError = undefined;
    if (!retry) this.succeededCount = 0;
    this.completedCount = this.succeededCount;
    this.state = 'running';
    this.onStateChange?.('running');
    this.onProgress?.(this.completedCount, this.blocks.length);

    let nextIndex = 0;
    const worker = async () => {
      while (generation === this.generation && nextIndex < pending.length) {
        if (this.state === 'paused') await this.pausePromise;
        if (generation !== this.generation) return;
        const index = nextIndex++;
        const block = pending[index];
        if (!block) return;
        try {
          const translations: string[] = [];
          const chunks = splitText(block.text);
          for (let chunkIndex = 0; chunkIndex < chunks.length; chunkIndex++) {
            if ((this.state as QueueState) === 'paused') await this.pausePromise;
            if (generation !== this.generation) return;
            const response = await chrome.runtime.sendMessage({
              type: MessageType.TRANSLATE_PARAGRAPH,
              payload: {
                text: chunks[chunkIndex], to: targetLang, sessionId,
                requestId: `${sessionId}:${index}:${chunkIndex}`, bypassCache: retry,
              },
            });
            if (generation !== this.generation) return;
            const translation = response?.data?.translation;
            if (!response?.success || typeof translation !== 'string' || !translation.trim()) {
              throw new Error(response?.error || '未返回译文');
            }
            translations.push(translation.trim());
          }
          const translation = translations.join('\n');
          if (this.onTranslated?.(block, translation) === false) throw new Error('页面内容已变化');
          this.succeededCount++;
        } catch (err) {
          if (generation !== this.generation) return;
          this.failedBlocks.push(block);
          this.lastError = err instanceof Error ? err.message : '翻译失败';
        }
        this.completedCount++;
        this.onProgress?.(this.completedCount, this.blocks.length);
      }
    };

    await Promise.all(Array.from({ length: Math.min(5, pending.length) }, worker));
    if (generation !== this.generation) return;
    this.sessionId = null;
    this.state = 'done';
    this.onStateChange?.('done');
  }

  pause(): void {
    if (this.state !== 'running') return;
    this.state = 'paused';
    this.pausePromise = new Promise<void>((resolve) => { this.pauseResolve = resolve; });
    this.onStateChange?.('paused');
  }

  resume(): void {
    if (this.state !== 'paused') return;
    this.state = 'running';
    this.releasePause();
    this.onStateChange?.('running');
  }

  cancel(): void {
    ++this.generation;
    this.stopSession();
    this.state = 'idle';
    this.onStateChange?.('idle');
  }

  private releasePause(): void {
    this.pauseResolve?.();
    this.pausePromise = null;
    this.pauseResolve = null;
  }

  private stopSession(): void {
    this.releasePause();
    const sessionId = this.sessionId;
    this.sessionId = null;
    if (sessionId) {
      void chrome.runtime.sendMessage({
        type: MessageType.CANCEL_TRANSLATE, payload: { sessionId },
      }).catch(() => {});
    }
  }
}

function splitText(text: string): string[] {
  const chunks: string[] = [];
  let remaining = text;
  while (remaining.length > MAX_TEXT_LENGTH) {
    let end = MAX_TEXT_LENGTH;
    const boundary = Math.max(remaining.lastIndexOf('\n', end - 1), remaining.lastIndexOf(' ', end - 1));
    if (boundary > end / 2) end = boundary + 1;
    if (/[\uD800-\uDBFF]/.test(remaining[end - 1])) end--;
    const chunk = remaining.slice(0, end);
    if (chunk.trim()) chunks.push(chunk);
    remaining = remaining.slice(end);
  }
  if (remaining.trim()) chunks.push(remaining);
  return chunks;
}
