import { MessageType } from '@shared/types';
import type { UsageStats, WordEntry } from '@shared/types';
import { sendMessage, showError, clearError } from '@shared/messages';

export async function renderStats(container: HTMLElement) {
  container.innerHTML = `
    <h1 class="page-title">使用统计</h1>
    <div class="card">
      <div class="stat-grid" id="stat-grid">
        <div class="stat-card"><div class="stat-value" id="s-total">-</div><div class="stat-label">总翻译次数</div></div>
        <div class="stat-card"><div class="stat-value" id="s-today">-</div><div class="stat-label">今日翻译</div></div>
        <div class="stat-card"><div class="stat-value" id="s-words">-</div><div class="stat-label">生词数量</div></div>
        <div class="stat-card"><div class="stat-value" id="s-cache-hits">-</div><div class="stat-label">缓存命中</div></div>
        <div class="stat-card"><div class="stat-value" id="s-cache-miss">-</div><div class="stat-label">缓存未命中</div></div>
      </div>
    </div>
    <div class="card">
      <div class="card-title">数据管理</div>
      <div class="btn-group">
        <button class="btn btn-danger" id="btn-clear-cache">清除翻译缓存</button>
      </div>
    </div>
  `;

  // Load stats
  try {
    const stats = await sendMessage<UsageStats>(MessageType.GET_STATS);

    container.querySelector('#s-total')!.textContent = String(stats.totalTranslations ?? 0);
    container.querySelector('#s-today')!.textContent = String(stats.todayTranslations ?? 0);
    container.querySelector('#s-cache-hits')!.textContent = String(stats.cacheHits ?? 0);
    container.querySelector('#s-cache-miss')!.textContent = String(stats.cacheMisses ?? 0);

    // Load word count
    const words = await sendMessage<WordEntry[]>(MessageType.GET_WORDS);
    container.querySelector('#s-words')!.textContent = String(words.length);
  } catch (error) { showError(container, error); }

  container.querySelector('#btn-clear-cache')!.addEventListener('click', async () => {
    const button = container.querySelector('#btn-clear-cache') as HTMLButtonElement;
    if (button.disabled) return;
    button.disabled = true; clearError(container);
    try { await sendMessage(MessageType.CLEAR_CACHE); button.textContent = '翻译缓存已清除'; }
    catch (error) { showError(container, error); }
    finally { button.disabled = false; }
  });
}
