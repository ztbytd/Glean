import type { UserConfig } from './types';

export const DEFAULT_CONFIG: UserConfig = {
  providers: [],
  activeProviderId: '',
  targetLang: 'zh-CN',
  maxTextLength: 5000,
  theme: 'system',
  enableAnimation: true,
  showFloatingButton: true,
  floatingButtonPosition: null,
  enableCache: true,
  cacheTTLHours: 24,
};

export const CACHE_DB_NAME = 'glean-cache';
export const CACHE_STORE_NAME = 'translations';
export const WORDBOOK_DB_NAME = 'glean-wordbook';
export const WORDBOOK_STORE_NAME = 'words';

export const MAX_TEXT_LENGTH = 5000;
export const MAX_CONTEXT_LENGTH = 2000;
export const CACHE_SCHEMA_VERSION = 2;
export const CACHE_MAX_ENTRIES = 2000;
export const AI_TIMEOUTS = { requestMs: 30000, idleMs: 20000, totalMs: 120000 };

export const SUPPORTED_LANGUAGES = [
  { code: 'zh-CN', name: '简体中文' },
  { code: 'zh-TW', name: '繁体中文' },
  { code: 'en', name: 'English' },
  { code: 'ja', name: '日本語' },
  { code: 'ko', name: '한국어' },
  { code: 'fr', name: 'Français' },
  { code: 'de', name: 'Deutsch' },
  { code: 'es', name: 'Español' },
  { code: 'ru', name: 'Русский' },
];

export const SM2_DEFAULTS = {
  easeFactor: 2.5,
  interval: 1,
  repetitions: 0,
};

export const STATS_STORAGE_KEY = 'glean-stats';
export const CONFIG_STORAGE_KEY = 'glean-config';
