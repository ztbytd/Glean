import { afterEach, beforeEach, expect, it, vi } from 'vitest';
let local: Record<string, any>;
beforeEach(() => {
  vi.resetModules(); local = {};
  vi.stubGlobal('chrome', { storage: { local: {
    get: vi.fn(async (key: string) => ({ [key]: structuredClone(local[key]) })),
    set: vi.fn(async (value: any) => { Object.assign(local, structuredClone(value)); }),
  } } });
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

it('serializes concurrent events and counts one total/today per completed translation', async () => {
  const { recordTranslation, getStats } = await import('@background/stats');
  await Promise.all(Array.from({ length: 100 }, (_value, index) => recordTranslation(index % 2 === 0)));
  expect(await getStats()).toMatchObject({ totalTranslations: 100, todayTranslations: 100, cacheHits: 50, cacheMisses: 50 });
});

it('resets today on a read at the local calendar boundary', async () => {
  vi.useFakeTimers(); vi.setSystemTime(new Date(2026, 11, 2, 0, 1));
  local['glean-stats'] = { totalTranslations: 10, todayTranslations: 7, cacheHits: 2, cacheMisses: 8, lastResetDate: '2026-12-01' };
  const { getStats, recordTranslation } = await import('@background/stats');
  expect(await getStats()).toMatchObject({ totalTranslations: 10, todayTranslations: 0, lastResetDate: '2026-12-02' });
  await recordTranslation(true);
  expect(await getStats()).toMatchObject({ totalTranslations: 11, todayTranslations: 1, cacheHits: 3 });
});

it('recovers the serialization queue after storage rejects', async () => {
  const { recordTranslation, getStats } = await import('@background/stats');
  vi.mocked(chrome.storage.local.set).mockRejectedValueOnce(new Error('fixture failure'));
  await expect(recordTranslation(false)).rejects.toThrow();
  await recordTranslation(false);
  expect((await getStats()).totalTranslations).toBe(1);
});
