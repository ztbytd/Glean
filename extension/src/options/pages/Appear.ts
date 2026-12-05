import type { UserConfig } from '@shared/types';
import { showError, clearError } from '@shared/messages';
import { applyTheme } from '@shared/theme';

export function renderAppear(
  container: HTMLElement,
  config: UserConfig,
  saveConfig: (p: Partial<UserConfig>) => Promise<void>,
) {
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
}
