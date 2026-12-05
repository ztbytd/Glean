import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import html from '../../src/options/index.html?raw';
import { DEFAULT_CONFIG } from '@shared/constants';
const flush = async () => { for (let i = 0; i < 12; i++) await Promise.resolve(); };
let changed: (changes: any, area: string) => void;
beforeEach(() => {
  vi.resetModules();
  document.body.innerHTML = new DOMParser().parseFromString(html, 'text/html').body.innerHTML;
  vi.stubGlobal('chrome', {
    runtime: { sendMessage: vi.fn(async message => message.type === 'GET_CONFIG'
      ? { success: true, data: { ...structuredClone(DEFAULT_CONFIG), theme: 'dark' } }
      : { success: false, error: 'storage rejected' }) },
    storage: { onChanged: { addListener: (listener: typeof changed) => { changed = listener; } } },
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
