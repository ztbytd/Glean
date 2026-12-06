import type { UserConfig, AIProvider } from './types';
import { DEFAULT_CONFIG, CONFIG_STORAGE_KEY, SUPPORTED_LANGUAGES, MAX_TEXT_LENGTH } from './constants';

let pendingWrite: Promise<unknown> = Promise.resolve();

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function validateProvider(value: unknown): AIProvider {
  if (!isRecord(value)) throw new Error('接口配置格式无效');
  for (const key of ['id', 'name', 'baseURL', 'model'] as const) {
    if (typeof value[key] !== 'string' || !value[key].trim()) throw new Error('请填写接口名称、Base URL 和模型');
  }
  let url: URL;
  try { url = new URL(value.baseURL as string); } catch { throw new Error('Base URL 必须是有效的 HTTP 或 HTTPS 地址'); }
  if (!['http:', 'https:'].includes(url.protocol) || !url.hostname || url.username || url.password) {
    throw new Error('Base URL 必须是有效的 HTTP 或 HTTPS 地址，且不能包含用户名或密码');
  }
  if (typeof value.apiKey !== 'string' || typeof value.enabled !== 'boolean' ||
      typeof value.createdAt !== 'number' || !Number.isFinite(value.createdAt)) throw new Error('接口配置格式无效');
  return {
    id: (value.id as string).trim(), name: (value.name as string).trim(), baseURL: (value.baseURL as string).trim(),
    model: (value.model as string).trim(), apiKey: value.apiKey.trim(), enabled: value.enabled, createdAt: value.createdAt,
  };
}

function validateConfig(value: UserConfig): UserConfig {
  if (!Array.isArray(value.providers)) throw new Error('接口列表格式无效');
  const providers = value.providers.map(validateProvider);
  if (new Set(providers.map(p => p.id)).size !== providers.length) throw new Error('接口标识不能重复');
  if (typeof value.activeProviderId !== 'string' || (value.activeProviderId && !providers.some(p => p.id === value.activeProviderId))) throw new Error('当前接口不存在');
  if (!SUPPORTED_LANGUAGES.some(l => l.code === value.targetLang)) throw new Error('目标语言无效');
  if (!['system', 'light', 'dark'].includes(value.theme)) throw new Error('主题无效');
  if (!Number.isInteger(value.cacheTTLHours) || value.cacheTTLHours < 1 || value.cacheTTLHours > 720) throw new Error('缓存有效期应为 1–720 小时的整数');
  if (!Number.isInteger(value.maxTextLength) || value.maxTextLength < 1 || value.maxTextLength > MAX_TEXT_LENGTH) throw new Error(`文字长度应为 1–${MAX_TEXT_LENGTH} 的整数`);
  for (const key of ['enableAnimation', 'enableCache', 'showFloatingButton'] as const) if (typeof value[key] !== 'boolean') throw new Error('开关配置格式无效');
  const position = value.floatingButtonPosition;
  if (position !== null && (!isRecord(position) || typeof position.x !== 'number' || typeof position.y !== 'number' ||
      !Number.isFinite(position.x) || !Number.isFinite(position.y) || position.x < 0 || position.x > 1 || position.y < 0 || position.y > 1)) {
    throw new Error('悬浮图标位置应为 0–1 之间的坐标');
  }
  return { ...value, providers, floatingButtonPosition: position === null ? null : { x: position.x, y: position.y } };
}

export async function getConfig(): Promise<UserConfig> {
  const result = await chrome.storage.local.get(CONFIG_STORAGE_KEY);
  const stored: unknown = result[CONFIG_STORAGE_KEY];
  const config = structuredClone(DEFAULT_CONFIG);
  if (!isRecord(stored)) return config;
  // A damaged field must not prevent the rest of the settings page from opening.
  if (Array.isArray(stored.providers)) {
    const ids = new Set<string>();
    config.providers = stored.providers.flatMap(value => {
      try { const provider = validateProvider(value); if (ids.has(provider.id)) return []; ids.add(provider.id); return [provider]; }
      catch { return []; }
    });
  }
  config.activeProviderId = typeof stored.activeProviderId === 'string' && config.providers.some(p => p.id === stored.activeProviderId)
    ? stored.activeProviderId : config.providers[0]?.id ?? '';
  for (const key of ['targetLang', 'maxTextLength', 'theme', 'enableAnimation', 'showFloatingButton', 'floatingButtonPosition', 'enableCache', 'cacheTTLHours'] as const) {
    if (!(key in stored)) continue;
    try { Object.assign(config, validateConfig({ ...config, [key]: stored[key] } as UserConfig)); } catch { /* retain the valid default */ }
  }
  return config;
}

function mutateConfig(mutate: (current: UserConfig) => UserConfig): Promise<UserConfig> {
  const operation = pendingWrite.then(async () => {
    const updated = validateConfig(mutate(await getConfig()));
    await chrome.storage.local.set({ [CONFIG_STORAGE_KEY]: updated });
    return structuredClone(updated);
  });
  pendingWrite = operation.catch(() => undefined);
  return operation;
}

export function setConfig(partial: Partial<UserConfig>): Promise<UserConfig> {
  if (!isRecord(partial)) return Promise.reject(new Error('配置格式无效'));
  const updates = structuredClone(partial);
  return mutateConfig(current => ({ ...current, ...updates }));
}

export async function getActiveProvider(): Promise<AIProvider | null> {
  const config = await getConfig();
  return config.providers.find(p => p.id === config.activeProviderId && p.enabled)
    ?? config.providers.find(p => p.enabled) ?? null;
}

export function addProvider(provider: AIProvider): Promise<UserConfig> {
  const copy = structuredClone(provider);
  return mutateConfig(current => ({ ...current, providers: [...current.providers, copy], activeProviderId: current.activeProviderId || copy.id }));
}

export function removeProvider(id: string): Promise<UserConfig> {
  return mutateConfig(current => {
    const providers = current.providers.filter(p => p.id !== id);
    return { ...current, providers, activeProviderId: current.activeProviderId === id ? providers[0]?.id ?? '' : current.activeProviderId };
  });
}

export function updateProvider(id: string, updates: Partial<AIProvider>): Promise<UserConfig> {
  const copy = structuredClone(updates);
  return mutateConfig(current => ({ ...current, providers: current.providers.map(p => p.id === id ? { ...p, ...copy, id: p.id } : p) }));
}
