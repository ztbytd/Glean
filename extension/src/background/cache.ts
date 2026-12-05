import type { CacheEntry, CacheIdentity, TranslationResult } from '@shared/types';
import { openDB, dbGet, dbPut, dbDelete, dbGetAll, dbClear } from '@shared/storage';
import { CACHE_DB_NAME, CACHE_STORE_NAME, CACHE_SCHEMA_VERSION, CACHE_MAX_ENTRIES } from '@shared/constants';
import { getConfig } from '@shared/config';
import { getChatCompletionsURL } from '@shared/endpoint';
import { isUsableTranslation } from '@shared/text';

let databasePromise: Promise<IDBDatabase> | null = null;
let writes = 0;
const fallbackIdentity: CacheIdentity = { mode: 'selection', providerId: '', baseURL: '', model: '' };

function healthy(result: TranslationResult): boolean {
  return !!result && typeof result.original === 'string' && typeof result.provider === 'string'
    && Number.isFinite(result.timestamp) && isUsableTranslation(result.translation);
}

async function prune(database: IDBDatabase): Promise<number> {
  const entries = await dbGetAll<CacheEntry>(database, CACHE_STORE_NAME);
  const now = Date.now();
  let removed = 0;
  const keep: CacheEntry[] = [];
  for (const entry of entries) {
    if (entry.version !== CACHE_SCHEMA_VERSION || !healthy(entry.result) || !Number.isFinite(entry.expiresAt) || entry.expiresAt <= now) {
      await dbDelete(database, CACHE_STORE_NAME, entry.key);
      removed++;
    } else keep.push(entry);
  }
  keep.sort((a, b) => b.result.timestamp - a.result.timestamp);
  for (const entry of keep.slice(CACHE_MAX_ENTRIES)) {
    await dbDelete(database, CACHE_STORE_NAME, entry.key);
    removed++;
  }
  return removed;
}

async function getDB(): Promise<IDBDatabase> {
  if (!databasePromise) {
    databasePromise = openDB(CACHE_DB_NAME, CACHE_STORE_NAME, 1, 'key').then(async database => {
      // Only the translation cache database is migrated. The wordbook is separate.
      await prune(database);
      database.onversionchange = () => { database.close(); databasePromise = null; };
      return database;
    }).catch(error => { databasePromise = null; throw error; });
  }
  return databasePromise;
}

export function makeCacheKey(text: string, to: string, identity: CacheIdentity = fallbackIdentity): string {
  return JSON.stringify([CACHE_SCHEMA_VERSION, text.trim(), to, identity.mode, identity.context?.trim() ?? '',
    identity.providerId, identity.baseURL ? getChatCompletionsURL(identity.baseURL) : '', identity.model.trim()]);
}

export async function getCached(text: string, to: string, identity: CacheIdentity = fallbackIdentity): Promise<TranslationResult | null> {
  if (!(await getConfig()).enableCache) return null;
  const database = await getDB();
  const key = makeCacheKey(text, to, identity);
  const entry = await dbGet<CacheEntry>(database, CACHE_STORE_NAME, key);
  if (!entry) return null;
  if (entry.version !== CACHE_SCHEMA_VERSION || !healthy(entry.result) || !Number.isFinite(entry.expiresAt) || entry.expiresAt <= Date.now()) {
    await dbDelete(database, CACHE_STORE_NAME, key);
    return null;
  }
  return { ...entry.result, original: text };
}

export async function setCache(text: string, to: string, result: TranslationResult, identity: CacheIdentity = fallbackIdentity): Promise<void> {
  if (!healthy(result)) return;
  const config = await getConfig();
  if (!config.enableCache) return;
  const database = await getDB();
  const ttl = Number.isFinite(config.cacheTTLHours) ? Math.max(1, Math.min(720, config.cacheTTLHours)) : 24;
  await dbPut(database, CACHE_STORE_NAME, {
    key: makeCacheKey(text, to, identity), version: CACHE_SCHEMA_VERSION, result: { ...result, original: text },
    expiresAt: Date.now() + ttl * 60 * 60 * 1000,
  } satisfies CacheEntry);
  if (++writes % 50 === 0) await prune(database);
}

export async function cleanExpired(): Promise<number> { return prune(await getDB()); }

export async function clearAllCache(): Promise<void> {
  await dbClear(await getDB(), CACHE_STORE_NAME);
}
