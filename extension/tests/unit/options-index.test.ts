import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import html from '../../src/options/index.html?raw';
import { DEFAULT_CONFIG } from '@shared/constants';
import type { UserConfig } from '@shared/types';
const flush = async () => { for (let i = 0; i < 12; i++) await Promise.resolve(); };
let changed: (changes: any, area: string) => void;
beforeEach(() => {
  vi.resetModules();
  document.body.innerHTML = new DOMParser().parseFromString(html, 'text/html').body.innerHTML;
  const listeners = new Set<typeof changed>();
  changed = (changes, area) => { for (const listener of [...listeners]) listener(changes, area); };
  vi.stubGlobal('chrome', {
    runtime: { sendMessage: vi.fn(async message => message.type === 'GET_CONFIG'
      ? { success: true, data: { ...structuredClone(DEFAULT_CONFIG), theme: 'dark' } }
      : { success: false, error: 'storage rejected' }) },
    storage: { onChanged: { addListener: (listener: typeof changed) => { listeners.add(listener); }, removeListener: (listener: typeof changed) => { listeners.delete(listener); } } },
  });
});
afterEach(() => { window.dispatchEvent(new Event('pagehide')); vi.unstubAllGlobals(); document.documentElement.removeAttribute('data-theme'); });

it('applies stored theme and follows external theme changes and config removal', async () => {
  await import('@options/index'); await flush();
  expect(document.documentElement.dataset.theme).toBe('dark');
  changed({ 'glean-config': { newValue: { theme: 'light' } } }, 'local');
  expect(document.documentElement.dataset.theme).toBe('light');
  changed({ 'glean-config': { oldValue: {} } }, 'local');
  expect(document.documentElement.dataset.theme).toBe('system');
});

it('propagates SET_CONFIG failure to the open provider form', async () => {
  await import('@options/index'); await flush();
  document.querySelector<HTMLButtonElement>('#btn-add-provider')!.click();
  for (const [id, value] of Object.entries({ name: 'Local', url: 'http://localhost:11434', key: '', model: 'qwen' })) document.querySelector<HTMLInputElement>(`#pf-${id}`)!.value = value;
  document.querySelector<HTMLButtonElement>('#btn-save-provider')!.click(); await flush();
  expect(document.querySelector('.page-error')!.textContent).toContain('storage rejected');
  expect(document.querySelectorAll('.provider-card')).toHaveLength(0);
  expect(document.querySelector<HTMLElement>('#provider-form-card')!.style.display).toBe('block');
});

it('keeps the open appearance controls in sync with page hides, pending saves and config removal', async () => {
  let saved: UserConfig = { ...structuredClone(DEFAULT_CONFIG), theme: 'dark' };
  let completeSave!: () => void;
  const send = vi.mocked(chrome.runtime.sendMessage);
  send.mockImplementation(async (message: any) => {
    if (message.type === 'GET_CONFIG') return { success: true, data: structuredClone(saved) };
    if (message.type === 'SET_CONFIG') {
      const pending = new Promise<void>(resolve => { completeSave = resolve; });
      await pending;
      return { success: true, data: { ...saved, ...message.payload } };
    }
    return { success: true };
  });
  await import('@options/index'); await flush();
  document.querySelector<HTMLButtonElement>('[data-page="appear"]')!.click(); await flush();
  const root = document.querySelector<HTMLElement>('#page-appear')!;
  const toggle = root.querySelector<HTMLButtonElement>('#toggle-floating-button')!;
  const theme = root.querySelector<HTMLSelectElement>('#theme')!;
  theme.value = 'light';
  saved = { ...saved, showFloatingButton: false, floatingButtonPosition: { x: 0.25, y: 0.75 } };
  changed({ 'glean-config': { newValue: structuredClone(saved) } }, 'local');
  expect(root.querySelector('#toggle-floating-button')).toBe(toggle);
  expect(theme.value).toBe('light');
  expect(toggle.getAttribute('aria-checked')).toBe('false');
  expect(send.mock.calls.filter(([message]) => message.type === 'SET_CONFIG')).toHaveLength(0);
  toggle.click(); toggle.click(); await flush();
  expect(send.mock.calls.filter(([message]) => message.type === 'SET_CONFIG')).toHaveLength(1);
  expect(send).toHaveBeenLastCalledWith({ type: 'SET_CONFIG', payload: { showFloatingButton: true } });
  expect(toggle.disabled).toBe(true);
  changed({ 'glean-config': { newValue: { ...saved, showFloatingButton: true } } }, 'local');
  changed({ 'glean-config': { newValue: { ...saved, showFloatingButton: false } } }, 'local');
  completeSave(); await flush();
  expect(toggle.getAttribute('aria-checked')).toBe('false');
  expect(toggle.disabled).toBe(false);
  changed({ 'glean-config': { oldValue: saved } }, 'local');
  expect(toggle.getAttribute('aria-checked')).toBe('true');
  expect(send.mock.calls.filter(([message]) => message.type === 'SET_CONFIG')).toHaveLength(1);
  document.querySelector<HTMLButtonElement>('[data-page="ai"]')!.click(); await flush();
  changed({ 'glean-config': { newValue: saved } }, 'local');
  expect(toggle.getAttribute('aria-checked')).toBe('true');
});
