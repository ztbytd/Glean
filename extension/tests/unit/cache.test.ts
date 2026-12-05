import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { CacheIdentity } from '@shared/types';

const mock = vi.hoisted(() => ({ stores: new Map<string, Map<string, any>>(), config: { enableCache: true, cacheTTLHours: 24 }, open: vi.fn() }));
function store(name: string, table: string) {
  const key = `${name}/${table}`;
  if (!mock.stores.has(key)) mock.stores.set(key, new Map());
  return mock.stores.get(key)!;
}
vi.mock('@shared/config', () => ({ getConfig: async () => mock.config }));
vi.mock('@shared/storage', () => ({
  openDB: async (name: string) => { mock.open(name); return { name, close() {} }; },
  dbGet: async (db: any, table: string, key: string) => structuredClone(store(db.name, table).get(key)),
  dbPut: async (db: any, table: string, value: any) => { store(db.name, table).set(value.key ?? value.id, structuredClone(value)); },
  dbDelete: async (db: any, table: string, key: string) => { store(db.name, table).delete(key); },
  dbGetAll: async (db: any, table: string) => structuredClone([...store(db.name, table).values()]),
  dbClear: async (db: any, table: string) => { store(db.name, table).clear(); },
}));
const identity: CacheIdentity = { mode: 'selection', providerId: 'fixture', baseURL: 'https://fixture.invalid/v1', model: 'fixture', context: 'Money bank' };
const result = { original: 'bank', translation: '银行', explanation: 'Financial institution', provider: 'Fixture', timestamp: Date.now() };

beforeEach(() => { vi.resetModules(); mock.stores.clear(); mock.open.mockClear(); mock.config = { enableCache: true, cacheTTLHours: 24 }; });

describe('cache identity and validation', () => {
  it('stores valid results and retrieves the current original text', async () => {
    const cache = await import('@background/cache');
    expect(await cache.getCached('bank', 'zh-CN', identity)).toBeNull();
    await cache.setCache('bank', 'zh-CN', result, identity);
    expect((await cache.getCached('bank', 'zh-CN', identity))?.translation).toBe('银行');
  });

  it.each([
    { ...identity, context: 'River bank' },
    { ...identity, mode: 'paragraph' as const },
    { ...identity, model: 'new-model' },
    { ...identity, providerId: 'new-provider' },
    { ...identity, baseURL: 'https://another.invalid/v1' },
  ])('does not reuse a different semantic identity %j', async other => {
    const cache = await import('@background/cache');
    await cache.setCache('bank', 'zh-CN', result, identity);
    expect(await cache.getCached('bank', 'zh-CN', other)).toBeNull();
  });

  it('keeps case-sensitive source text separate', async () => {
    const cache = await import('@background/cache');
    await cache.setCache('US', 'zh-CN', { ...result, original: 'US', translation: '美国' }, identity);
    expect(await cache.getCached('us', 'zh-CN', identity)).toBeNull();
  });

  it('does not persist empty or metadata-only translations', async () => {
    const cache = await import('@background/cache');
    await cache.setCache('bank', 'zh-CN', { ...result, translation: '' }, identity);
    await cache.setCache('bank', 'zh-CN', { ...result, translation: '---explanation---\nfixture' }, identity);
    expect(store('glean-cache', 'translations').size).toBe(0);
  });

  it('deletes expired or corrupted versioned entries when reading', async () => {
    const cache = await import('@background/cache');
    await cache.setCache('bank', 'zh-CN', result, identity);
    const key = cache.makeCacheKey('bank', 'zh-CN', identity);
    store('glean-cache', 'translations').get(key).result.translation = '';
    expect(await cache.getCached('bank', 'zh-CN', identity)).toBeNull();
    expect(store('glean-cache', 'translations').has(key)).toBe(false);
    await cache.setCache('bank', 'zh-CN', result, identity);
    store('glean-cache', 'translations').get(key).expiresAt = Date.now() - 1;
    expect(await cache.getCached('bank', 'zh-CN', identity)).toBeNull();
  });

  it('cleans legacy cache while preserving every wordbook field', async () => {
    const legacyCache = store('glean-cache', 'translations');
    legacyCache.set('bank|zh-CN', { key: 'bank|zh-CN', result: { ...result, translation: '' }, expiresAt: Date.now() + 100000 });
    legacyCache.set('old|zh-CN', { key: 'old|zh-CN', result, expiresAt: Date.now() + 100000 });
    const word = { id: 'saved-word', word: 'bank', translation: '银行', context: 'fixture', sourceURL: 'https://fixture.invalid', tags: ['saved'], easeFactor: 1.8, interval: 6, repetitions: 2, nextReview: 123456789, createdAt: 100, updatedAt: 200 };
    const wordbook = store('glean-wordbook', 'words');
    wordbook.set(word.id, structuredClone(word));
    const cache = await import('@background/cache');
    expect(await cache.getCached('bank', 'zh-CN', identity)).toBeNull();
    expect(legacyCache.size).toBe(0);
    expect(wordbook.get(word.id)).toEqual(word);
    await cache.clearAllCache();
    expect(wordbook.get(word.id)).toEqual(word);
    expect(mock.open.mock.calls.every(([name]) => name === 'glean-cache')).toBe(true);
  });

  it('respects disabled cache', async () => {
    mock.config.enableCache = false;
    const cache = await import('@background/cache');
    await cache.setCache('bank', 'zh-CN', result, identity);
    expect(await cache.getCached('bank', 'zh-CN', identity)).toBeNull();
    expect(mock.open).not.toHaveBeenCalled();
  });
});
