import type { UserConfig } from '@shared/types';
import { MessageType } from '@shared/types';
import { sendMessage, showError } from '@shared/messages';
import { applyTheme } from '@shared/theme';
import { renderAIConfig } from './pages/AIConfig';
import { renderTranslate } from './pages/Translate';
import { renderAppear } from './pages/Appear';
import { renderWordbook } from './pages/Wordbook';
import { renderStats } from './pages/Stats';

let currentConfig: UserConfig;
let renderVersion = 0;
let disposePage: (() => void) | undefined;

async function loadConfig(): Promise<UserConfig> {
  currentConfig = await sendMessage<UserConfig>(MessageType.GET_CONFIG);
  applyTheme(currentConfig.theme);
  return currentConfig;
}

async function saveConfig(partial: Partial<UserConfig>) {
  currentConfig = await sendMessage<UserConfig>(MessageType.SET_CONFIG, partial);
  applyTheme(currentConfig.theme);
}

// Navigation
const navItems = document.querySelectorAll('.nav-item');
const pages = document.querySelectorAll('.page');

navItems.forEach((item) => {
  item.addEventListener('click', () => {
    const page = (item as HTMLElement).dataset.page!;
    navItems.forEach((n) => n.classList.remove('active'));
    item.classList.add('active');
    pages.forEach((p) => p.classList.remove('active'));
    document.getElementById(`page-${page}`)!.classList.add('active');
    renderPage(page);
  });
});

async function renderPage(page: string) {
  const version = ++renderVersion;
  disposePage?.(); disposePage = undefined;
  const container = document.getElementById(`page-${page}`)!;
  try {
    await loadConfig();
    if (version !== renderVersion) return;
    switch (page) {
      case 'ai':
        renderAIConfig(container, currentConfig, saveConfig);
        break;
      case 'translate':
        renderTranslate(container, currentConfig, saveConfig);
        break;
      case 'appear': {
        const cleanup = renderAppear(container, currentConfig, saveConfig);
        if (version === renderVersion) disposePage = cleanup; else cleanup();
        break;
      }
      case 'wordbook': {
        const cleanup = renderWordbook(container);
        if (version === renderVersion) disposePage = cleanup; else cleanup();
        break;
      }
      case 'stats':
        await renderStats(container);
        break;
    }
  } catch (error) { if (version === renderVersion) showError(container, error); }
}

chrome.storage.onChanged.addListener((changes, area) => {
  const next = changes['glean-config']?.newValue as UserConfig | undefined;
  if (area === 'local' && changes['glean-config']) applyTheme(next?.theme ?? 'system');
});
window.addEventListener('pagehide', () => disposePage?.());

// Initial render
renderPage('ai');
