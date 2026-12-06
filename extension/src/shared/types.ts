// ========== AI Provider ==========

export interface AIProvider {
  id: string;
  name: string;
  baseURL: string;
  apiKey: string;
  model: string;
  enabled: boolean;
  createdAt: number;
}

// ========== Translation ==========

export interface TranslationRequest {
  text: string;
  from?: string;
  to: string;
  context?: string; // 划选文字的上下文句子
  bypassCache?: boolean;
}

export interface ParagraphTranslationRequest {
  text: string;
  to: string;
  sessionId?: string;
  requestId?: string;
  bypassCache?: boolean;
}

export interface CacheIdentity {
  mode: 'selection' | 'paragraph';
  context?: string;
  providerId: string;
  baseURL: string;
  model: string;
}

export interface TranslationResult {
  original: string;
  translation: string;
  phonetic?: string;
  partOfSpeech?: string;
  explanation?: string;
  examples?: string[];
  provider: string;
  timestamp: number;
}

// ========== Wordbook ==========

export interface WordEntry {
  id: string;
  word: string;
  translation: string;
  phonetic?: string;
  context?: string;       // 原文所在句子
  sourceURL?: string;
  tags: string[];
  // SM-2 间隔复习
  easeFactor: number;     // 初始 2.5
  interval: number;       // 天
  repetitions: number;
  nextReview: number;     // timestamp
  createdAt: number;
  updatedAt: number;
}

export type WordbookExportFormat = 'anki' | 'csv' | 'json';

// ========== Config ==========

export type ThemeMode = 'light' | 'dark' | 'system';

export interface FloatingButtonPosition {
  x: number;
  y: number;
}

export interface UserConfig {
  // AI Providers
  providers: AIProvider[];
  activeProviderId: string;
  // 翻译行为
  targetLang: string;
  maxTextLength: number;
  // 外观
  theme: ThemeMode;
  enableAnimation: boolean;
  showFloatingButton: boolean;
  floatingButtonPosition: FloatingButtonPosition | null;
  // 缓存
  enableCache: boolean;
  cacheTTLHours: number;
}

// ========== Cache ==========

export interface CacheEntry {
  key: string;
  version: number;
  result: TranslationResult;
  expiresAt: number;
}

// ========== Messages ==========

export enum MessageType {
  TRANSLATE = 'TRANSLATE',
  CANCEL_TRANSLATE = 'CANCEL_TRANSLATE',
  TEST_CONNECTION = 'TEST_CONNECTION',
  ADD_WORD = 'ADD_WORD',
  REMOVE_WORD = 'REMOVE_WORD',
  GET_WORDS = 'GET_WORDS',
  EXPORT_WORDS = 'EXPORT_WORDS',
  GET_REVIEW_WORDS = 'GET_REVIEW_WORDS',
  REVIEW_WORD = 'REVIEW_WORD',
  GET_CONFIG = 'GET_CONFIG',
  SET_CONFIG = 'SET_CONFIG',
  CLEAR_CACHE = 'CLEAR_CACHE',
  GET_STATS = 'GET_STATS',
  CONTEXT_MENU_TRANSLATE = 'CONTEXT_MENU_TRANSLATE',
  TRANSLATE_PARAGRAPH = 'TRANSLATE_PARAGRAPH',
}

export interface Message<T = unknown> {
  type: MessageType;
  payload: T;
}

export interface MessageResponse<T = unknown> {
  success: boolean;
  data?: T;
  error?: string;
}

// ========== Streaming Translation (Port-based) ==========

export const STREAM_PORT_NAME = 'glean-translate';

export interface StreamTranslateRequest {
  type: 'stream-translate';
  payload: { text: string; to: string; context?: string; bypassCache?: boolean };
  requestId: number;
}

export type StreamMessage =
  | { type: 'stream-cache-hit'; data: TranslationResult; requestId: number }
  | { type: 'stream-delta'; text: string; requestId: number }
  | { type: 'stream-done'; data: TranslationResult; requestId: number }
  | { type: 'stream-error'; error: string; requestId: number };

// ========== Stats ==========

export interface UsageStats {
  totalTranslations: number;
  totalWords: number;
  todayTranslations: number;
  cacheHits: number;
  cacheMisses: number;
  lastResetDate: string;
}
