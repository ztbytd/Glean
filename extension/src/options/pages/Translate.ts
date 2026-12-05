import type { UserConfig } from '@shared/types';
import { SUPPORTED_LANGUAGES } from '@shared/constants';
import { showError, clearError } from '@shared/messages';

export function renderTranslate(
  container: HTMLElement,
  config: UserConfig,
  saveConfig: (p: Partial<UserConfig>) => Promise<void>,
) {
  const langOptions = SUPPORTED_LANGUAGES.map(
    (l) => `<option value="${l.code}" ${l.code === config.targetLang ? 'selected' : ''}>${l.name}</option>`,
  ).join('');

  container.innerHTML = `
    <h1 class="page-title">翻译设置</h1>
    <div class="card">
      <div class="card-title">目标语言</div>
      <div class="form-group">
        <select class="form-select" id="target-lang">${langOptions}</select>
      </div>
    </div>
    <div class="card">
      <div class="card-title">缓存</div>
      <div class="form-group" style="display:flex;align-items:center;gap:12px;">
        <button type="button" class="toggle ${config.enableCache ? 'active' : ''}" id="toggle-cache" role="switch" aria-checked="${config.enableCache}" aria-label="启用翻译缓存"></button>
        <span>启用翻译缓存</span>
      </div>
      <div class="form-group">
        <label class="form-label">缓存有效期（小时）</label>
        <input class="form-input" type="number" id="cache-ttl" value="${config.cacheTTLHours}" min="1" max="720" />
      </div>
    </div>
  `;

  container.querySelector('#target-lang')!.addEventListener('change', async (e) => {
    const input = e.target as HTMLSelectElement; const value = input.value; input.disabled = true; clearError(container);
    try { await saveConfig({ targetLang: value }); config.targetLang = value; }
    catch (error) { input.value = config.targetLang; showError(container, error); }
    finally { input.disabled = false; }
  });

  const toggleCache = container.querySelector('#toggle-cache') as HTMLButtonElement;
  toggleCache.addEventListener('click', async () => {
    if (toggleCache.disabled) return;
    toggleCache.disabled = true; clearError(container); const active = !config.enableCache;
    try { await saveConfig({ enableCache: active }); config.enableCache = active; toggleCache.classList.toggle('active', active); toggleCache.setAttribute('aria-checked', String(active)); }
    catch (error) { showError(container, error); }
    finally { toggleCache.disabled = false; }
  });

  container.querySelector('#cache-ttl')!.addEventListener('change', async (e) => {
    const input = e.target as HTMLInputElement; clearError(container);
    const value = Number(input.value);
    if (!input.value.trim() || !Number.isInteger(value) || value < 1 || value > 720) {
      showError(container, new Error('缓存有效期应为 1–720 小时的整数')); return;
    }
    input.disabled = true;
    try { await saveConfig({ cacheTTLHours: value }); config.cacheTTLHours = value; }
    catch (error) { showError(container, error); }
    finally { input.disabled = false; }
  });
}
