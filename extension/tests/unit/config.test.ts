import { describe, it, expect, vi, beforeEach } from 'vitest';

// Mock chrome.storage.local
const store: Record<string, unknown> = {};

vi.stubGlobal('chrome', {
  storage: {
    local: {
      get: vi.fn(async (key: string) => structuredClone({ [key]: store[key] })),
      set: vi.fn(async (obj: Record<string, unknown>) => {
        Object.assign(store, structuredClone(obj));
      }),
    },
  },
});

// Need to import after mocking chrome
const { getConfig, setConfig, getActiveProvider, addProvider, removeProvider } = await import('@shared/config');
const { DEFAULT_CONFIG } = await import('@shared/constants');

describe('config', () => {
  beforeEach(() => {
    Object.keys(store).forEach((k) => delete store[k]);
  });

  it('returns default config when nothing stored', async () => {
    const config = await getConfig();
    expect(config.targetLang).toBe('zh-CN');
    expect(config.providers).toEqual([]);
  });

  it('keeps floating controls visible for old configs and recovers damaged position fields', async () => {
    store['glean-config'] = { targetLang: 'en', theme: 'dark' };
    expect(await getConfig()).toMatchObject({ targetLang: 'en', theme: 'dark', showFloatingButton: true, floatingButtonPosition: null });
    store['glean-config'] = { targetLang: 'en', showFloatingButton: 'false', floatingButtonPosition: { x: 0.5, y: Infinity } };
    expect(await getConfig()).toMatchObject({ targetLang: 'en', showFloatingButton: true, floatingButtonPosition: null });
    await setConfig({ showFloatingButton: false, floatingButtonPosition: { x: 0.25, y: 1 } });
    expect(await getConfig()).toMatchObject({ showFloatingButton: false, floatingButtonPosition: { x: 0.25, y: 1 } });
    await setConfig({ floatingButtonPosition: null });
    expect(await getConfig()).toMatchObject({ showFloatingButton: false, floatingButtonPosition: null });
  });

  it('rejects invalid floating settings without persisting them or blocking later writes', async () => {
    await setConfig({ floatingButtonPosition: { x: 0.2, y: 0.8 } });
    await expect(setConfig({ showFloatingButton: 0 as any })).rejects.toThrow('开关');
    for (const position of [{ x: -0.1, y: 0 }, { x: 0, y: 1.1 }, { x: NaN, y: 0 }, { x: 0, y: Infinity }, { x: '0.5', y: 0 }, [], undefined]) {
      await expect(setConfig({ floatingButtonPosition: position as any })).rejects.toThrow('位置');
    }
    expect((await getConfig()).floatingButtonPosition).toEqual({ x: 0.2, y: 0.8 });
    await setConfig({ showFloatingButton: false });
    expect((await getConfig()).showFloatingButton).toBe(false);
  });

  it('saves and reads partial config', async () => {
    await setConfig({ targetLang: 'en' });
    const config = await getConfig();
    expect(config.targetLang).toBe('en');
    // Other defaults preserved
    expect(config.enableAnimation).toBe(true);
  });

  it('returns null when no active provider', async () => {
    const provider = await getActiveProvider();
    expect(provider).toBeNull();
  });

  it('adds a provider and sets it as active', async () => {
    const provider = {
      id: 'test-1',
      name: 'Test',
      baseURL: 'https://api.test.com/v1',
      apiKey: 'sk-test',
      model: 'gpt-4o-mini',
      enabled: true,
      createdAt: Date.now(),
    };

    await addProvider(provider);
    const active = await getActiveProvider();
    expect(active).toBeTruthy();
    expect(active!.id).toBe('test-1');
  });

  it('removes a provider', async () => {
    const provider = {
      id: 'test-1',
      name: 'Test',
      baseURL: 'https://api.test.com/v1',
      apiKey: 'sk-test',
      model: 'gpt-4o-mini',
      enabled: true,
      createdAt: Date.now(),
    };

    await addProvider(provider);
    await removeProvider('test-1');
    const config = await getConfig();
    expect(config.providers).toHaveLength(0);
    expect(config.activeProviderId).toBe('');
  });

  it('preserves independent concurrent setting changes', async () => {
    await Promise.all([setConfig({ targetLang: 'en' }), setConfig({ enableCache: false }), setConfig({ theme: 'dark' })]);
    expect(await getConfig()).toMatchObject({ targetLang: 'en', enableCache: false, theme: 'dark' });
  });

  it('does not expose mutable default providers', async () => {
    const config = await getConfig();
    config.providers.push({ id: 'temporary' } as any);
    expect((await getConfig()).providers).toEqual([]);
    expect(DEFAULT_CONFIG.providers).toEqual([]);
  });

  it('rejects invalid settings and continues processing later saves', async () => {
    await expect(setConfig({ cacheTTLHours: 0 })).rejects.toThrow('1–720');
    await expect(setConfig({ cacheTTLHours: NaN })).rejects.toThrow('1–720');
    await expect(setConfig({ theme: 'invalid' as any })).rejects.toThrow('主题');
    await setConfig({ targetLang: 'en' });
    expect((await getConfig()).targetLang).toBe('en');
  });

  it('accepts keyless HTTP local providers and rejects invalid protocols', async () => {
    const provider = { id: 'local', name: 'Ollama', baseURL: 'http://localhost:11434/v1', apiKey: '', model: 'qwen', enabled: true, createdAt: 1 };
    await addProvider(provider);
    expect((await getActiveProvider())?.apiKey).toBe('');
    await expect(addProvider({ ...provider, id: 'bad', baseURL: 'file:///secret' })).rejects.toThrow('HTTP');
  });

  it('sanitizes damaged stored fields without discarding valid settings', async () => {
    store['glean-config'] = { targetLang: 'en', cacheTTLHours: -1, theme: 'broken', providers: null };
    expect(await getConfig()).toMatchObject({ targetLang: 'en', cacheTTLHours: 24, theme: 'system', providers: [] });
  });

  it('serializes concurrent provider additions and ignores disabled providers', async () => {
    const provider = { id: 'one', name: 'One', baseURL: 'https://example.test', apiKey: '', model: 'x', enabled: false, createdAt: 1 };
    await Promise.all([addProvider(provider), addProvider({ ...provider, id: 'two', enabled: true })]);
    expect((await getConfig()).providers).toHaveLength(2);
    expect((await getActiveProvider())?.id).toBe('two');
  });
});
