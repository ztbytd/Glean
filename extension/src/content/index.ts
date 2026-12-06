import { Popup } from './popup/Popup';
import { FloatingButton } from './immersive/FloatingButton';
import { MessageType } from '@shared/types';
import { CONFIG_STORAGE_KEY } from '@shared/constants';
import { extractSelectionContext } from './selection';

// Initialize popup
const popup = new Popup();
let floatingButton: FloatingButton | null = null;
let configRequestId = 0;

// Load config and apply
async function loadConfig() {
  const requestId = ++configRequestId;
  try {
    const response = await chrome.runtime.sendMessage({
      type: MessageType.GET_CONFIG,
      payload: null,
    });
    if (requestId === configRequestId && response.success && response.data) {
      popup.setConfig({
        enableAnimation: response.data.enableAnimation,
        theme: response.data.theme,
        targetLang: response.data.targetLang,
        maxTextLength: response.data.maxTextLength,
      });

      // Initialize immersive translation floating button
      if (!floatingButton) {
        floatingButton = new FloatingButton(response.data.targetLang);
      } else {
        floatingButton.setTargetLang(response.data.targetLang);
      }
      floatingButton.setConfig({
        showFloatingButton: response.data.showFloatingButton,
        floatingButtonPosition: response.data.floatingButtonPosition,
      });
    }
  } catch {
    // Extension context may be invalidated, silently ignore
  }
}

loadConfig();

// Re-apply config when settings change (e.g. user changes target language in Options page)
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && changes[CONFIG_STORAGE_KEY]) {
    loadConfig();
  }
});

// Listen for context menu translate
chrome.runtime.onMessage.addListener((message) => {
  if (message.type === MessageType.CONTEXT_MENU_TRANSLATE && message.payload?.text) {
    const selection = window.getSelection();
    let rect: DOMRect;
    let context: string | undefined;
    // Use window.getSelection().toString() to preserve line breaks across paragraphs
    // (Chrome's info.selectionText collapses newlines into spaces)
    const text = (selection && !selection.isCollapsed && selection.toString().trim())
      ? selection.toString().trim() : message.payload.text;
    if (selection && !selection.isCollapsed && selection.rangeCount) {
      rect = selection.getRangeAt(0).getBoundingClientRect();
      // Extract surrounding sentence as context (only useful for single words)
      const range = selection.getRangeAt(0);
      context = extractSelectionContext(range);
    } else {
      // Fallback: center of viewport
      rect = new DOMRect(window.innerWidth / 2 - 200, window.innerHeight / 3, 0, 0);
    }
    popup.show(text, rect, context);
  }
});

// Close popup on Escape
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    popup.forceHide();
  }
});
