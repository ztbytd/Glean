import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { WordEntry } from '@shared/types';
import { DEFAULT_CONFIG, CONFIG_STORAGE_KEY } from '@shared/constants';
import { renderWordbook } from '@options/pages/Wordbook';
import { renderAIConfig } from '@options/pages/AIConfig';
import { setConfig, getConfig } from '@shared/config';

const storage = vi.hoisted(() => ({ dbGetAll: vi.fn(), dbGet: vi.fn(), dbPut: vi.fn() }));
vi.mock('@shared/storage', () => ({ ...storage, openDB: vi.fn(async () => ({})), dbDelete: vi.fn() }));
import { reviewWord } from '@background/wordbook';

let dispose: (() => void) | undefined;
let root: HTMLElement;
const flush = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); };
const click = async (selector: string) => { (root.querySelector(selector) as HTMLButtonElement).click(); await flush(); };

beforeEach(() => {
  root = document.createElement('div'); document.body.replaceChildren(root);
  vi.useFakeTimers(); vi.spyOn(Math, 'random').mockReturnValue(0);
});
afterEach(() => { dispose?.(); dispose = undefined; vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe('independent learning integration review', () => {
  it('commits the initial wrong answer once after storage retry and never scores corrective practice', async () => {
    let stored: WordEntry = { id: 'one', word: 'alpha', translation: '甲', tags: [], interval: 30, repetitions: 4, easeFactor: 2.5, nextReview: 0, createdAt: 1, updatedAt: 1 };
    let failWrite = true;
    storage.dbGet.mockImplementation(async () => structuredClone(stored));
    storage.dbGetAll.mockImplementation(async () => [structuredClone(stored)]);
    storage.dbPut.mockImplementation(async (_db, _store, value) => {
      if (failWrite) { failWrite = false; throw new Error('transaction aborted'); }
      stored = structuredClone(value);
    });
    const runtime = vi.fn(async (message: any) => {
      if (message.type === 'GET_WORDS' || message.type === 'GET_REVIEW_WORDS') return { success: true, data: [structuredClone(stored)] };
      if (message.type === 'REVIEW_WORD') {
        try { return { success: true, data: await reviewWord(message.payload.id, message.payload.quality) }; }
        catch (error) { return { success: false, error: (error as Error).message }; }
      }
      return { success: true };
    });
    vi.stubGlobal('chrome', { runtime: { sendMessage: runtime } });
    dispose = renderWordbook(root); await flush(); await click('#btn-review');
    const input = root.querySelector<HTMLInputElement>('#spell-input')!;
    input.value = 'wrong'; await click('#spell-submit');
    expect(stored).toMatchObject({ repetitions: 4, interval: 30, easeFactor: 2.5 });
    expect(root.querySelector('#feedback-banner')!.textContent).toContain('transaction aborted');
    await vi.advanceTimersByTimeAsync(5000);
    expect(root.querySelector('#spell-input')).toBe(input);
    await click('#feedback-banner button');
    expect(stored).toMatchObject({ repetitions: 0, interval: 1, easeFactor: 1.96 });
    await vi.advanceTimersByTimeAsync(2500);
    const retryInput = root.querySelector<HTMLInputElement>('#spell-input')!;
    retryInput.value = 'alpha'; await click('#spell-submit'); await vi.advanceTimersByTimeAsync(1500);
    const calls = () => runtime.mock.calls.filter(([message]) => message.type === 'REVIEW_WORD');
    expect(calls()).toHaveLength(2);
    expect(calls().every(([message]) => message.payload.quality === 1)).toBe(true);
    expect(stored).toMatchObject({ repetitions: 0, interval: 1, easeFactor: 1.96 });
    await click('#btn-retry-wrong');
    root.querySelector<HTMLInputElement>('#spell-input')!.value = 'alpha';
    await click('#spell-submit'); await vi.advanceTimersByTimeAsync(1500);
    expect(calls()).toHaveLength(2);
    expect(stored.interval).toBe(1);
  });

  it('keeps a failed provider save editable and creates exactly one provider on retry', async () => {
    let persisted: Record<string, unknown> = {};
    let failWrite = true;
    const set = vi.fn(async (value: Record<string, unknown>) => {
      if (failWrite) { failWrite = false; throw new Error('storage unavailable'); }
      persisted = structuredClone(value);
    });
    vi.stubGlobal('chrome', { storage: { local: {
      get: vi.fn(async (key: string) => ({ [key]: structuredClone(persisted[key]) })), set,
    } } });
    const config = structuredClone(DEFAULT_CONFIG);
    renderAIConfig(root, config, async partial => { await setConfig(partial); });
    await click('#btn-add-provider');
    for (const [id, value] of Object.entries({ name: 'Local', url: 'http://localhost:11434/v1', key: '', model: 'qwen' })) {
      root.querySelector<HTMLInputElement>('#pf-' + id)!.value = value;
    }
    await click('#btn-save-provider');
    expect(config.providers).toHaveLength(0);
    expect(persisted[CONFIG_STORAGE_KEY]).toBeUndefined();
    expect(root.querySelector('.page-error')!.textContent).toContain('storage unavailable');
    expect((root.querySelector('#provider-form-card') as HTMLElement).style.display).toBe('block');
    await click('#btn-save-provider');
    const saved = await getConfig();
    expect(saved.providers).toHaveLength(1);
    expect(config.providers).toHaveLength(1);
    expect(saved.providers[0]).toMatchObject({ name: 'Local', apiKey: '', model: 'qwen' });
    expect(saved.activeProviderId).toBe(saved.providers[0].id);
    expect(root.querySelectorAll('.provider-card')).toHaveLength(1);
    expect(set).toHaveBeenCalledTimes(2);
  });
});
