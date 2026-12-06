import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { UserConfig, WordEntry } from '@shared/types';
import { DEFAULT_CONFIG } from '@shared/constants';
import { renderAIConfig } from '@options/pages/AIConfig';
import { renderTranslate } from '@options/pages/Translate';
import { renderAppear } from '@options/pages/Appear';
import { renderStats } from '@options/pages/Stats';
import { renderWordbook } from '@options/pages/Wordbook';

const flush = async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); };
const click = async (element: Element | null) => { expect(element).not.toBeNull(); (element as HTMLElement).click(); await flush(); };
const word = (i: number, overrides: Partial<WordEntry> = {}): WordEntry => ({ id: `w${i}`, word: `word${i}`, translation: `译${i}`, tags: [], easeFactor: 2.5, repetitions: 0, interval: 1, nextReview: 0, createdAt: i, updatedAt: 0, ...overrides });
let root: HTMLElement;
let disposals: (() => void)[] = [];
beforeEach(() => { root = document.createElement('div'); document.body.replaceChildren(root); vi.spyOn(Math, 'random').mockReturnValue(0); });
afterEach(() => { disposals.forEach(fn => fn()); disposals = []; vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); document.documentElement.removeAttribute('data-theme'); });

async function reviewFixture(initial: WordEntry[]) {
  vi.useFakeTimers(); let words = [...initial];
  const send = vi.fn(async (message: any) => {
    if (message.type === 'GET_WORDS' || message.type === 'GET_REVIEW_WORDS') return { success: true, data: words };
    if (message.type === 'REMOVE_WORD') words = words.filter(w => w.id !== message.payload);
    return { success: true, data: undefined };
  });
  vi.stubGlobal('chrome', { runtime: { sendMessage: send } });
  disposals.push(renderWordbook(root)); await flush();
  const start = async () => click(root.querySelector('#btn-review'));
  const reviewCalls = () => send.mock.calls.map(([message]) => message).filter(m => m.type === 'REVIEW_WORD');
  const answer = async (value: string) => {
    const input = root.querySelector<HTMLInputElement>('#spell-input, #fill-input');
    if (input) { input.value = value; input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); await flush(); }
    else await click([...root.querySelectorAll<HTMLElement>('.option-btn')].find(b => b.dataset.value === value) ?? null);
  };
  return { send, start, reviewCalls, answer };
}

describe('review regressions', () => {
  it('preserves quoted correct choice values and saves quality 5', async () => {
    const f = await reviewFixture([word(1, { translation: '"译1"' }), word(2, { translation: '"译2"' })]); await f.start();
    const number = root.querySelector('#question-card')!.textContent!.match(/word(\d+)/)![1];
    const correct = `"译${number}"`; await f.answer(correct);
    expect(root.querySelector('#feedback-banner')!.textContent).toContain('正确');
    expect(f.reviewCalls()[0].payload).toMatchObject({ quality: 5 });
  });

  it('persists the first wrong answer immediately and does not score practice retries', async () => {
    const f = await reviewFixture([word(1, { repetitions: 4, interval: 30 })]); await f.start(); await f.answer('wrong');
    expect(f.reviewCalls()).toHaveLength(1); expect(f.reviewCalls()[0].payload).toEqual({ id: 'w1', quality: 1 });
    await vi.advanceTimersByTimeAsync(2500);
    expect(root.querySelectorAll('.option-btn')).toHaveLength(0); expect(root.querySelector('#spell-input')).not.toBeNull();
    await f.answer('word1'); expect(f.reviewCalls()).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1500); await click(root.querySelector('#btn-retry-wrong')); await f.answer('word1');
    expect(f.reviewCalls()).toHaveLength(1);
  });

  it('cancels old feedback timers when exiting and starting another session', async () => {
    const f = await reviewFixture([word(1)]); await f.start(); await f.answer('word1');
    await click(root.querySelector('#btn-exit-review')); await f.start();
    await vi.advanceTimersByTimeAsync(2000);
    expect(root.querySelector('#spell-input')).not.toBeNull(); expect(root.querySelector('#btn-back-to-wordbook')).toBeNull();
  });

  it('counts only the 15 words actually asked in a larger due set', async () => {
    const f = await reviewFixture(Array.from({ length: 20 }, (_, i) => word(i + 1))); await f.start();
    for (let i = 0; i < 15; i++) {
      const number = root.querySelector('#question-card')!.textContent!.match(/word(\d+)/)![1]; await f.answer(`译${number}`); await vi.advanceTimersByTimeAsync(1500);
    }
    expect(f.reviewCalls()).toHaveLength(15);
    const label = [...root.querySelectorAll('div')].find(el => el.textContent === '一次通过')!;
    expect(label.previousElementSibling!.textContent).toBe('15');
  });

  it('uses spelling when translations provide no distinct distractors', async () => {
    const f = await reviewFixture([word(1, { translation: '相同' }), word(2, { translation: '相同' })]); await f.start();
    expect(root.querySelectorAll('.option-btn')).toHaveLength(0); expect(root.querySelector('#spell-input')).not.toBeNull();
  });

  it('retains the search query after deleting a matching word', async () => {
    await reviewFixture([word(1), word(2), word(10)]);
    const input = root.querySelector<HTMLInputElement>('#word-search')!; input.value = 'word1'; input.dispatchEvent(new Event('input'));
    await click(root.querySelector('.btn-remove[data-id="w1"]'));
    expect(input.value).toBe('word1'); expect(root.querySelector('#word-list')!.textContent).toContain('word10'); expect(root.querySelector('#word-list')!.textContent).not.toContain('word2');
  });

  it('keeps the question until a failed review save is retried successfully', async () => {
    const f = await reviewFixture([word(1)]); const normal = f.send.getMockImplementation()!; let failed = false;
    f.send.mockImplementation(async message => { if (message.type === 'REVIEW_WORD' && !failed) { failed = true; return { success: false, error: 'storage failed' }; } return normal(message); });
    await f.start(); await f.answer('word1');
    expect(root.querySelector('#feedback-banner')!.textContent).toContain('storage failed');
    await vi.advanceTimersByTimeAsync(5000); expect(root.querySelector('#spell-input')).not.toBeNull();
    await click(root.querySelector('#feedback-banner button')); await vi.advanceTimersByTimeAsync(1500);
    expect(root.querySelector('#btn-back-to-wordbook')).not.toBeNull();
  });
});

function fillProvider(key = '') {
  for (const [id, value] of Object.entries({ name: 'Local', url: 'http://localhost:11434/v1', key, model: 'qwen' })) (root.querySelector(`#pf-${id}`) as HTMLInputElement).value = value;
}

describe('settings feedback and validation', () => {
  it('saves keyless local providers', async () => {
    const config = structuredClone(DEFAULT_CONFIG); const save = vi.fn(async () => {}); renderAIConfig(root, config, save);
    await click(root.querySelector('#btn-add-provider')); fillProvider(); await click(root.querySelector('#btn-save-provider'));
    expect(save).toHaveBeenCalledOnce(); expect(config.providers[0].apiKey).toBe(''); expect(root.querySelectorAll('.provider-card')).toHaveLength(1);
  });
  it('retains editing values and local state when saving fails', async () => {
    const config = structuredClone(DEFAULT_CONFIG); renderAIConfig(root, config, async () => { throw new Error('write failed'); });
    await click(root.querySelector('#btn-add-provider')); fillProvider(); await click(root.querySelector('#btn-save-provider'));
    expect(root.querySelector('.page-error')!.textContent).toContain('write failed'); expect(config.providers).toHaveLength(0);
    expect((root.querySelector('#provider-form-card') as HTMLElement).style.display).toBe('block'); expect((root.querySelector('#pf-model') as HTMLInputElement).value).toBe('qwen');
  });
  it('allows only one pending provider save', async () => {
    let resolve!: () => void; const save = vi.fn(() => new Promise<void>(done => { resolve = done; })); const config = structuredClone(DEFAULT_CONFIG);
    renderAIConfig(root, config, save); await click(root.querySelector('#btn-add-provider')); fillProvider();
    await click(root.querySelector('#btn-save-provider')); await click(root.querySelector('#btn-save-provider'));
    expect(save).toHaveBeenCalledOnce(); expect(config.providers).toHaveLength(0); resolve(); await flush(); expect(config.providers).toHaveLength(1);
  });
  it('shows required field and URL errors without saving', async () => {
    const save = vi.fn(async () => {}); renderAIConfig(root, structuredClone(DEFAULT_CONFIG), save); await click(root.querySelector('#btn-add-provider'));
    await click(root.querySelector('#btn-save-provider')); expect(root.querySelector('.page-error')!.textContent).toContain('名称');
    fillProvider(); (root.querySelector('#pf-url') as HTMLInputElement).value = 'file:///private'; await click(root.querySelector('#btn-save-provider'));
    expect(root.querySelector('.page-error')!.textContent).toContain('HTTP'); expect(save).not.toHaveBeenCalled();
  });
  it.each(['', '0', '-1', '721', '1.5'])('does not persist invalid cache TTL %j', async value => {
    const save = vi.fn(async () => {}); renderTranslate(root, structuredClone(DEFAULT_CONFIG), save);
    const input = root.querySelector<HTMLInputElement>('#cache-ttl')!; input.value = value; input.dispatchEvent(new Event('change')); await flush();
    expect(save).not.toHaveBeenCalled(); expect(root.querySelector('.page-error')!.textContent).toContain('1–720');
  });
  it('applies saved theme and rolls back failed theme selection', async () => {
    const config = structuredClone(DEFAULT_CONFIG); const save = vi.fn(async (_partial: Partial<UserConfig>) => {}); renderAppear(root, config, save);
    const select = root.querySelector<HTMLSelectElement>('#theme')!; select.value = 'dark'; select.dispatchEvent(new Event('change')); await flush();
    expect(document.documentElement.dataset.theme).toBe('dark');
    save.mockRejectedValueOnce(new Error('failed')); select.value = 'light'; select.dispatchEvent(new Event('change')); await flush();
    expect(select.value).toBe('dark'); expect(document.documentElement.dataset.theme).toBe('dark');
  });
  it('saves floating visibility and resets position without changing visibility', async () => {
    const config = { ...structuredClone(DEFAULT_CONFIG), floatingButtonPosition: { x: 0.25, y: 0.75 } };
    const save = vi.fn(async (_partial: Partial<UserConfig>) => {}); renderAppear(root, config, save);
    const toggle = root.querySelector<HTMLButtonElement>('#toggle-floating-button')!;
    await click(toggle);
    expect(save).toHaveBeenLastCalledWith({ showFloatingButton: false });
    expect(config.showFloatingButton).toBe(false);
    expect(toggle.getAttribute('aria-checked')).toBe('false');
    await click(root.querySelector('#reset-floating-position'));
    expect(save).toHaveBeenLastCalledWith({ floatingButtonPosition: null });
    expect(config.floatingButtonPosition).toBeNull();
    expect(config.showFloatingButton).toBe(false);
    await click(toggle);
    expect(config.showFloatingButton).toBe(true);
    expect(toggle.getAttribute('aria-checked')).toBe('true');
  });
  it('retains floating visibility and position after a failed save and allows retry', async () => {
    const position = { x: 0.25, y: 0.75 };
    const config = { ...structuredClone(DEFAULT_CONFIG), floatingButtonPosition: position };
    const save = vi.fn(async (_partial: Partial<UserConfig>) => { throw new Error('保存失败'); }); renderAppear(root, config, save);
    const toggle = root.querySelector<HTMLButtonElement>('#toggle-floating-button')!;
    const reset = root.querySelector<HTMLButtonElement>('#reset-floating-position')!;
    await click(toggle);
    expect(config.showFloatingButton).toBe(true);
    expect(toggle.getAttribute('aria-checked')).toBe('true');
    expect(toggle.disabled).toBe(false);
    expect(root.querySelector('.page-error')!.textContent).toContain('保存失败');
    await click(reset);
    expect(config.floatingButtonPosition).toEqual(position);
    expect(reset.disabled).toBe(false);
    save.mockResolvedValueOnce(undefined);
    await click(toggle);
    expect(config.showFloatingButton).toBe(false);
    expect(root.querySelector('.page-error')).toBeNull();
  });
  it('shows a cache clear error instead of a success message', async () => {
    vi.stubGlobal('chrome', { runtime: { sendMessage: vi.fn(async message => message.type === 'CLEAR_CACHE' ? { success: false, error: 'clear failed' } : { success: true, data: message.type === 'GET_WORDS' ? [] : {} }) } });
    await renderStats(root); await click(root.querySelector('#btn-clear-cache'));
    expect(root.querySelector('.page-error')!.textContent).toContain('clear failed'); expect(root.querySelector('#btn-clear-cache')!.textContent).toBe('清除翻译缓存');
  });
});
