import type { UserConfig } from '@shared/types';
import { showError, clearError } from '@shared/messages';
import { applyTheme } from '@shared/theme';
import { CONFIG_STORAGE_KEY, DEFAULT_CONFIG } from '@shared/constants';

export function renderAppear(
  container: HTMLElement,
  config: UserConfig,
  saveConfig: (p: Partial<UserConfig>) => Promise<void>,
) {
  let mounted = true;
  let floatingRevision = 0;
  container.innerHTML = `
    <h1 class="page-title">外观设置</h1>
    <div class="card">
      <div class="card-title">主题</div>
      <div class="form-group">
        <select class="form-select" id="theme">
          <option value="system" ${config.theme === 'system' ? 'selected' : ''}>跟随系统</option>
          <option value="light" ${config.theme === 'light' ? 'selected' : ''}>浅色</option>
          <option value="dark" ${config.theme === 'dark' ? 'selected' : ''}>深色</option>
        </select>
      </div>
    </div>
    <div class="card">
      <div class="card-title">显示选项</div>
      <div class="form-group" style="display:flex;align-items:center;gap:12px;flex-wrap:wrap;">
        <button type="button" class="toggle ${config.showFloatingButton ? 'active' : ''}" id="toggle-floating-button" role="switch" aria-checked="${config.showFloatingButton}" aria-label="显示网页悬浮图标"></button>
        <span>显示网页悬浮图标</span>
        <button type="button" class="btn btn-secondary btn-sm" id="reset-floating-position" style="margin-left:auto;">重置位置</button>
      </div>
      <div class="form-group" style="display:flex;align-items:center;gap:12px;">
        <button type="button" class="toggle ${config.enableAnimation ? 'active' : ''}" id="toggle-animation" role="switch" aria-checked="${config.enableAnimation}" aria-label="启用动画效果"></button>
        <span>启用动画效果</span>
      </div>
    </div>
  `;

  container.querySelector('#theme')!.addEventListener('change', async (e) => {
    const input = e.target as HTMLSelectElement; const theme = input.value as UserConfig['theme']; input.disabled = true; clearError(container);
    try { await saveConfig({ theme }); config.theme = theme; applyTheme(theme); }
    catch (error) { input.value = config.theme; showError(container, error); }
    finally { input.disabled = false; }
  });

  const toggleAnim = container.querySelector('#toggle-animation') as HTMLButtonElement;
  toggleAnim.addEventListener('click', async () => {
    if (toggleAnim.disabled) return;
    toggleAnim.disabled = true; clearError(container); const active = !config.enableAnimation;
    try { await saveConfig({ enableAnimation: active }); config.enableAnimation = active; toggleAnim.classList.toggle('active', active); toggleAnim.setAttribute('aria-checked', String(active)); }
    catch (error) { showError(container, error); }
    finally { toggleAnim.disabled = false; }
  });

  const toggleFloating = container.querySelector('#toggle-floating-button') as HTMLButtonElement;
  toggleFloating.addEventListener('click', async () => {
    if (toggleFloating.disabled) return;
    toggleFloating.disabled = true; clearError(container); const active = !config.showFloatingButton;
    const revision = floatingRevision;
    try {
      await saveConfig({ showFloatingButton: active });
      if (mounted && revision === floatingRevision) {
        config.showFloatingButton = active;
        toggleFloating.classList.toggle('active', active);
        toggleFloating.setAttribute('aria-checked', String(active));
      }
    } catch (error) { if (mounted) showError(container, error); }
    finally { if (mounted) toggleFloating.disabled = false; }
  });

  const resetPosition = container.querySelector('#reset-floating-position') as HTMLButtonElement;
  resetPosition.addEventListener('click', async () => {
    if (resetPosition.disabled) return;
    resetPosition.disabled = true; clearError(container);
    const revision = floatingRevision;
    try {
      await saveConfig({ floatingButtonPosition: null });
      if (mounted && revision === floatingRevision) config.floatingButtonPosition = null;
    }
    catch (error) { if (mounted) showError(container, error); }
    finally { if (mounted) resetPosition.disabled = false; }
  });

  const onStorageChanged = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
    if (!mounted || area !== 'local' || !changes[CONFIG_STORAGE_KEY]) return;
    ++floatingRevision;
    const next = changes[CONFIG_STORAGE_KEY].newValue as Partial<UserConfig> | undefined;
    const visible = typeof next?.showFloatingButton === 'boolean' ? next.showFloatingButton : DEFAULT_CONFIG.showFloatingButton;
    const position = next?.floatingButtonPosition;
    config.showFloatingButton = visible;
    config.floatingButtonPosition = position && typeof position.x === 'number' && typeof position.y === 'number' &&
      Number.isFinite(position.x) && Number.isFinite(position.y) && position.x >= 0 && position.x <= 1 && position.y >= 0 && position.y <= 1
      ? { x: position.x, y: position.y } : DEFAULT_CONFIG.floatingButtonPosition;
    toggleFloating.classList.toggle('active', visible);
    toggleFloating.setAttribute('aria-checked', String(visible));
  };
  const storageChanges = typeof chrome === 'undefined' ? undefined : chrome.storage?.onChanged;
  storageChanges?.addListener(onStorageChanged);
  return () => {
    mounted = false;
    storageChanges?.removeListener(onStorageChanged);
  };
}
