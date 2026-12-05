import { handleMessage, handleTranslatePort } from './router';
import { cleanExpired } from './cache';
import { STREAM_PORT_NAME, MessageType } from '@shared/types';

// Register Port listener for streaming translation
chrome.runtime.onConnect.addListener((port) => {
  if (port.name === STREAM_PORT_NAME) handleTranslatePort(port);
});

// Register message listener
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  handleMessage(message, sender).then(sendResponse);
  return true; // keep channel open for async response
});

// Context menu for translating selected text + first-use onboarding
chrome.runtime.onInstalled.addListener((details) => {
  chrome.contextMenus.create({
    id: 'glean-translate',
    title: '用 Glean 翻译',
    contexts: ['selection'],
  });

  // First install: open settings page to guide user configuration
  if (details.reason === 'install') {
    chrome.tabs.create({ url: chrome.runtime.getURL('src/options/index.html') });
  }
});

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId === 'glean-translate' && info.selectionText && tab?.id) {
    // Send signal to content script; it will use window.getSelection() to preserve line breaks
    // (info.selectionText collapses newlines into spaces)
    chrome.tabs.sendMessage(tab.id, {
      type: MessageType.CONTEXT_MENU_TRANSLATE,
      payload: { text: info.selectionText },
    });
  }
});

// Periodic cache cleanup (every 6 hours)
chrome.alarms.create('clean-cache', { periodInMinutes: 360 });
chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name === 'clean-cache') {
    await cleanExpired();
  }
});

// Open options page when extension icon clicked
chrome.action.onClicked.addListener(() => {
  chrome.runtime.openOptionsPage();
});

console.log('[Glean] Background service worker loaded');
