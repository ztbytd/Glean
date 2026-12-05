import type { UsageStats } from '@shared/types';
import { STATS_STORAGE_KEY } from '@shared/constants';

let queue: Promise<unknown> = Promise.resolve();
function serialize<T>(action: () => Promise<T>): Promise<T> {
  const next = queue.then(action, action);
  queue = next.catch(() => {});
  return next;
}

function today(): string {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

async function load(): Promise<UsageStats> {
  const stored = (await chrome.storage.local.get(STATS_STORAGE_KEY))[STATS_STORAGE_KEY] ?? {};
  const count = (key: keyof UsageStats) => typeof stored[key] === 'number' && Number.isFinite(stored[key]) ? Math.max(0, Math.floor(stored[key])) : 0;
  return { totalTranslations: count('totalTranslations'), totalWords: count('totalWords'),
    todayTranslations: stored.lastResetDate === today() ? count('todayTranslations') : 0,
    cacheHits: count('cacheHits'), cacheMisses: count('cacheMisses'), lastResetDate: today() };
}

/** One completed user translation, including a cache hit, is counted exactly once. */
export function recordTranslation(cacheHit: boolean): Promise<void> {
  return serialize(async () => {
    const stats = await load();
    stats.totalTranslations++;
    stats.todayTranslations++;
    if (cacheHit) stats.cacheHits++;
    else stats.cacheMisses++;
    await chrome.storage.local.set({ [STATS_STORAGE_KEY]: stats });
  });
}

export function getStats(): Promise<UsageStats> {
  return serialize(async () => {
    const stats = await load();
    await chrome.storage.local.set({ [STATS_STORAGE_KEY]: stats });
    return stats;
  });
}
