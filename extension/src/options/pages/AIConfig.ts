import type { UserConfig, AIProvider } from '@shared/types';
import { MessageType } from '@shared/types';
import { sendMessage, showError, clearError } from '@shared/messages';

export function renderAIConfig(container: HTMLElement, config: UserConfig, saveConfig: (p: Partial<UserConfig>) => Promise<void>) {
  container.innerHTML = `
    <h1 class="page-title">AI 接口管理</h1>
    <div class="card"><div class="card-title">已配置的接口</div><div id="provider-list"></div>
      <button class="btn btn-secondary" id="btn-add-provider" style="margin-top:12px;">+ 添加新接口</button></div>
    <div class="card" id="provider-form-card" style="display:none;">
      <div class="card-title" id="form-title">添加接口</div>
      <div class="form-group"><label class="form-label" for="pf-name">名称</label><input class="form-input" id="pf-name" placeholder="例：OpenAI / DeepSeek" /></div>
      <div class="form-group"><label class="form-label" for="pf-url">Base URL</label><input class="form-input" id="pf-url" placeholder="https://api.openai.com/v1" /></div>
      <div class="form-row">
        <div class="form-group"><label class="form-label" for="pf-key">API Key（无需鉴权时留空）</label><input class="form-input" id="pf-key" type="password" autocomplete="off" placeholder="sk-..." /></div>
        <div class="form-group"><label class="form-label" for="pf-model">模型</label><input class="form-input" id="pf-model" placeholder="gpt-4o-mini" /></div>
      </div>
      <div class="btn-group"><button class="btn btn-primary" id="btn-save-provider">保存</button><button class="btn btn-secondary" id="btn-test-provider">测试连接</button><button class="btn btn-danger" id="btn-cancel-provider">取消</button></div>
      <div id="test-result" role="status" aria-live="polite"></div>
    </div>`;
  let editingId: string | null = null;
  let saving = false;
  let formVersion = 0;

  function setSaving(value: boolean) {
    saving = value;
    container.querySelectorAll<HTMLButtonElement>('button').forEach(button => { button.disabled = value; });
    container.querySelectorAll<HTMLInputElement>('input').forEach(input => { input.disabled = value; });
    container.querySelector('#btn-save-provider')!.textContent = value ? '保存中…' : '保存';
  }
  async function commit(partial: Partial<UserConfig>, after?: () => void) {
    if (saving) return;
    setSaving(true); clearError(container);
    try {
      await saveConfig(partial);
      Object.assign(config, partial);
      after?.(); renderProviders();
    } catch (error) { showError(container, error); }
    finally { setSaving(false); }
  }
  function renderProviders() {
    const list = container.querySelector('#provider-list')!;
    list.replaceChildren();
    if (!config.providers.length) { list.textContent = '尚未添加 AI 接口，请点击下方按钮添加。'; return; }
    for (const provider of config.providers) {
      const row = document.createElement('div'); row.className = 'provider-card';
      const info = document.createElement('div'); info.className = 'provider-info';
      const name = document.createElement('div'); name.className = 'provider-name'; name.textContent = provider.name;
      const url = document.createElement('div'); url.className = 'provider-url'; url.textContent = `${provider.baseURL} · ${provider.model}`;
      info.append(name, url); row.append(info);
      const actions = document.createElement('div'); actions.style.cssText = 'display:flex;gap:6px;align-items:center;';
      const button = (label: string, className: string, run: () => void) => {
        const element = document.createElement('button'); element.className = `btn btn-sm ${className}`; element.textContent = label;
        element.addEventListener('click', run); actions.append(element);
      };
      if (provider.id === config.activeProviderId) {
        const badge = document.createElement('span'); badge.className = 'provider-badge'; badge.textContent = '当前使用'; actions.append(badge);
      } else button('激活', 'btn-secondary btn-activate', () => { void commit({ activeProviderId: provider.id }); });
      button('编辑', 'btn-secondary btn-edit', () => showForm(provider));
      button('删除', 'btn-danger btn-delete', () => {
        const providers = config.providers.filter(p => p.id !== provider.id);
        const activeProviderId = config.activeProviderId === provider.id ? providers[0]?.id ?? '' : config.activeProviderId;
        void commit({ providers, activeProviderId }, () => { if (editingId === provider.id) hideForm(); });
      });
      row.append(actions); list.append(row);
    }
  }
  function showForm(provider?: AIProvider) {
    if (saving) return;
    ++formVersion; clearError(container);
    (container.querySelector('#provider-form-card') as HTMLElement).style.display = 'block';
    container.querySelector('#form-title')!.textContent = provider ? '编辑接口' : '添加接口'; editingId = provider?.id ?? null;
    for (const [id, value] of Object.entries({ name: provider?.name, url: provider?.baseURL, key: provider?.apiKey, model: provider?.model })) {
      (container.querySelector(`#pf-${id}`) as HTMLInputElement).value = value ?? '';
    }
    container.querySelector('#test-result')!.textContent = '';
    (container.querySelector('#btn-test-provider') as HTMLButtonElement).disabled = false;
  }
  function hideForm() { ++formVersion; (container.querySelector('#provider-form-card') as HTMLElement).style.display = 'none'; editingId = null; }
  function readProvider(): AIProvider {
    const value = (id: string) => (container.querySelector(`#pf-${id}`) as HTMLInputElement).value.trim();
    const name = value('name'), baseURL = value('url'), apiKey = value('key'), model = value('model');
    for (const [id, field, label] of [['name', name, '名称'], ['url', baseURL, 'Base URL'], ['model', model, '模型']]) {
      if (!field) { (container.querySelector(`#pf-${id}`) as HTMLInputElement).focus(); throw new Error(`请填写${label}`); }
    }
    let url: URL; try { url = new URL(baseURL); } catch { throw new Error('Base URL 必须是有效的 HTTP 或 HTTPS 地址'); }
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw new Error('Base URL 必须是有效的 HTTP 或 HTTPS 地址，且不能包含用户名或密码');
    const existing = config.providers.find(p => p.id === editingId);
    return { id: editingId ?? crypto.randomUUID(), name, baseURL, apiKey, model, enabled: existing?.enabled ?? true, createdAt: existing?.createdAt ?? Date.now() };
  }
  container.querySelector('#btn-add-provider')!.addEventListener('click', () => showForm());
  container.querySelector('#btn-cancel-provider')!.addEventListener('click', hideForm);
  container.querySelector('#btn-save-provider')!.addEventListener('click', () => {
    if (saving) return;
    try {
      const provider = readProvider();
      const providers = editingId ? config.providers.map(p => p.id === editingId ? provider : p) : [...config.providers, provider];
      void commit({ providers, activeProviderId: config.activeProviderId || provider.id }, hideForm);
    } catch (error) { showError(container, error); }
  });
  container.querySelector('#btn-test-provider')!.addEventListener('click', async () => {
    const button = container.querySelector('#btn-test-provider') as HTMLButtonElement;
    const result = container.querySelector('#test-result')!;
    const version = formVersion;
    try {
      const provider = readProvider(); clearError(container); button.disabled = true; result.textContent = '测试中…';
      const data = await sendMessage<{ latency: number }>(MessageType.TEST_CONNECTION, provider);
      if (version === formVersion) result.textContent = `连接成功！延迟: ${data.latency}ms`;
    } catch (error) {
      if (version === formVersion) result.textContent = `连接失败: ${error instanceof Error ? error.message : String(error)}`;
    } finally { if (version === formVersion && !saving) button.disabled = false; }
  });
  renderProviders();
}
