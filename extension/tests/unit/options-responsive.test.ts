import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import html from '../../src/options/index.html?raw';
import { DEFAULT_CONFIG } from '@shared/constants';
import { renderAIConfig } from '@options/pages/AIConfig';
import { renderWordbook } from '@options/pages/Wordbook';
import { renderStats } from '@options/pages/Stats';

let root: HTMLElement;
let cleanup: (() => void) | undefined;
const flush = async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); };
const style = (selector: string) => getComputedStyle(document.querySelector(selector)!);

beforeEach(() => {
  const parsed = new DOMParser().parseFromString(html, 'text/html');
  document.head.innerHTML = parsed.head.innerHTML;
  document.body.innerHTML = parsed.body.innerHTML;
  root = document.querySelector('#page-wordbook')!;
  vi.stubGlobal('chrome', { runtime: { sendMessage: vi.fn(async message => ({ success: true, data: message.type === 'GET_STATS' ? {} : [{ id: 'one', word: 'longword'.repeat(30), translation: '译文', tags: [], easeFactor: 2.5, createdAt: 1, nextReview: 0 }] })) } });
});
afterEach(() => { cleanup?.(); cleanup = undefined; vi.unstubAllGlobals(); document.head.replaceChildren(); });

function applyMobileRules() {
  // JSDOM has no viewport layout engine. Activate the narrow-screen CSS branch
  // explicitly so these tests check its computed styles against the real DOM.
  const sheet = document.querySelector('style')!.sheet!;
  const narrow = [...sheet.cssRules].find(rule => rule.type === 4 && (rule as CSSMediaRule).conditionText === '(max-width: 640px)') as CSSMediaRule;
  expect(narrow).toBeDefined();
  const active = document.createElement('style'); active.textContent = [...narrow.cssRules].map(rule => rule.cssText).join('\n'); document.head.append(active);
}

describe('options responsive layout contracts', () => {
  it('retains the desktop sidebar and spacing', () => {
    expect(style('.sidebar').width).toBe('220px');
    expect(style('.main').paddingRight).toBe('40px');
  });

  it('moves narrow-screen navigation above the content with compact spacing', () => {
    applyMobileRules();
    expect(style('.app').flexDirection).toBe('column');
    expect(style('.sidebar').width).toBe('auto');
    expect(style('.sidebar').flexWrap).toBe('wrap');
    expect(style('.nav-item').width).toBe('auto');
    expect(style('.main').paddingRight).toBe('12px');
  });

  it('allows wordbook toolbar, search and row actions to shrink and wrap', async () => {
    cleanup = renderWordbook(root); await flush(); applyMobileRules();
    expect(style('.wordbook-toolbar').flexWrap).toBe('wrap');
    expect(style('.wordbook-toolbar .btn-group').flexWrap).toBe('wrap');
    expect(style('#word-search').minWidth).toBe('0px');
    expect(style('.word-actions').flexWrap).toBe('wrap');
    expect(style('.word-actions').maxWidth).toBe('100%');
  });

  it('wraps long provider details and actions and stacks form columns', () => {
    const config = structuredClone(DEFAULT_CONFIG);
    config.providers = [{ id: 'one', name: 'LongName'.repeat(50), baseURL: `https://example.test/${'path'.repeat(80)}`, apiKey: '', model: 'model', enabled: true, createdAt: 1 }]; config.activeProviderId = 'one';
    renderAIConfig(root, config, async () => {}); applyMobileRules();
    expect(style('.provider-card').flexWrap).toBe('wrap');
    expect(style('.provider-info').minWidth).toBe('0px');
    expect(style('.provider-url').overflowWrap).toBe('anywhere');
    expect(style('.provider-card > :last-child').flexWrap).toBe('wrap');
    expect(style('.form-row').flexDirection).toBe('column');
    expect(style('#pf-model').minWidth).toBe('0px');
  });

  it('uses shrinkable columns for mobile statistics', async () => {
    await renderStats(root); applyMobileRules();
    expect(style('.stat-grid').gridTemplateColumns).toBe('repeat(2, minmax(0, 1fr))');
    expect(style('.stat-card').minWidth).toBe('0px');
  });
});
