import type { WordEntry, WordbookExportFormat } from '@shared/types';
import { MessageType } from '@shared/types';
import { sendMessage, showError, clearError } from '@shared/messages';

export function renderWordbook(container: HTMLElement) {
  let active = true;
  let stopReview: (() => void) | undefined;
  let searchQuery = '';
  container.innerHTML = `
    <h1 class="page-title">生词本</h1>
    <div class="card">
      <div class="wordbook-toolbar" style="display:flex;justify-content:space-between;align-items:center;margin-bottom:16px;">
        <input class="search-input" id="word-search" placeholder="搜索生词..." style="margin-bottom:0;flex:1;max-width:300px;" />
        <div class="btn-group" style="margin-top:0;gap:8px;display:flex;flex-wrap:wrap;">
          <button class="btn btn-primary btn-sm" id="btn-review">复习</button>
          <button class="btn btn-secondary btn-sm" id="btn-weak-words" style="border-color:#f59e0b;color:#b45309;">薄弱词</button>
          <button class="btn btn-secondary btn-sm" data-export="json">导出 JSON</button>
          <button class="btn btn-secondary btn-sm" data-export="csv">导出 CSV</button>
          <button class="btn btn-secondary btn-sm" data-export="anki">导出 Anki</button>
        </div>
      </div>
      <div id="review-badge" style="display:none;margin-bottom:12px;padding:8px 12px;background:#eef2ff;border-radius:8px;color:#4338ca;font-size:13px;"></div>
      <div id="word-list"></div>
      <div id="word-empty" style="display:none;text-align:center;padding:40px;color:var(--text-secondary);">
        暂无生词，划选文字并点击收藏按钮来添加。
      </div>
    </div>
    <div id="review-panel" style="display:none;"></div>
  `;

  let words: WordEntry[] = [];

  async function loadWords() {
    const data = await sendMessage<WordEntry[]>(MessageType.GET_WORDS);
    if (!active) return;
    words = data;
    filterAndRender();
    await updateReviewBadge();
  }

  async function updateReviewBadge() {
    const reviewWords = await sendMessage<WordEntry[]>(MessageType.GET_REVIEW_WORDS);
    if (!active) return;
    const badge = container.querySelector('#review-badge') as HTMLElement;
    const reviewBtn = container.querySelector('#btn-review') as HTMLButtonElement;
    if (reviewWords.length > 0) {
      badge.style.display = 'block';
      badge.textContent = `📖 ${reviewWords.length} 个生词待复习`;
      reviewBtn.textContent = `复习 (${reviewWords.length})`;
      reviewBtn.disabled = false;
      reviewBtn.style.opacity = '1';
      reviewBtn.style.cursor = 'pointer';
    } else {
      badge.style.display = 'none';
      reviewBtn.textContent = '暂无复习';
      reviewBtn.disabled = true;
      reviewBtn.style.opacity = '0.5';
      reviewBtn.style.cursor = 'not-allowed';
    }
  }

  let showWeakOnly = false;

  function filterAndRender(query = searchQuery) {
    let filtered = words;
    if (showWeakOnly) {
      filtered = filtered.filter((w) => w.easeFactor < 2.5);
    }
    if (query) {
      filtered = filtered.filter((w) => w.word.toLowerCase().includes(query) || w.translation.toLowerCase().includes(query));
    }

    const listEl = container.querySelector('#word-list')!;
    const emptyEl = container.querySelector('#word-empty') as HTMLElement;
    emptyEl.textContent = query ? '没有匹配的生词。' : showWeakOnly ? '暂无薄弱词，继续保持！' : '暂无生词，划选文字并点击收藏按钮来添加。';

    if (filtered.length === 0) {
      listEl.innerHTML = '';
      emptyEl.style.display = 'block';
      return;
    }

    emptyEl.style.display = 'none';
    listEl.innerHTML = [...filtered]
      .sort((a, b) => b.createdAt - a.createdAt)
      .map(
        (w) => `
      <div class="word-row" data-id="${w.id}">
        <div class="word-info">
          <div class="word-text">${esc(w.word)}${w.easeFactor < 2.5 ? '<span style="display:inline-block;margin-left:6px;font-size:10px;padding:1px 5px;border-radius:4px;background:#fef3c7;color:#b45309;">薄弱</span>' : ''}</div>
          <div class="word-translation">${esc(w.translation)}</div>
        </div>
        <div class="word-actions">
          <span style="font-size:11px;color:var(--text-secondary);white-space:nowrap;">${new Date(w.createdAt).toLocaleDateString()}</span>
          <button class="btn btn-sm btn-danger btn-remove" data-id="${w.id}" style="white-space:nowrap;">删除</button>
        </div>
      </div>`,
      )
      .join('');

    listEl.querySelectorAll('.btn-remove').forEach((btn) =>
      btn.addEventListener('click', async () => {
        const button = btn as HTMLButtonElement; if (button.disabled) return; button.disabled = true; clearError(container);
        const id = (btn as HTMLElement).dataset.id!;
        try { await sendMessage(MessageType.REMOVE_WORD, id); await loadWords(); }
        catch (error) { if (active) showError(container, error); }
        finally { if (active) button.disabled = false; }
      }),
    );
  }

  // Search
  container.querySelector('#word-search')!.addEventListener('input', (e) => {
    searchQuery = (e.target as HTMLInputElement).value.trim().toLowerCase();
    filterAndRender();
  });

  // Weak words filter
  container.querySelector('#btn-weak-words')!.addEventListener('click', () => {
    showWeakOnly = !showWeakOnly;
    const btn = container.querySelector('#btn-weak-words') as HTMLButtonElement;
    if (showWeakOnly) {
      btn.style.background = '#fef3c7';
      btn.style.fontWeight = '600';
    } else {
      btn.style.background = '';
      btn.style.fontWeight = '';
    }
    const query = (container.querySelector('#word-search') as HTMLInputElement).value.trim().toLowerCase();
    filterAndRender(query);
  });

  // Export buttons
  container.querySelectorAll('[data-export]').forEach((btn) =>
    btn.addEventListener('click', async () => {
      const button = btn as HTMLButtonElement; if (button.disabled) return; button.disabled = true; clearError(container);
      const format = (btn as HTMLElement).dataset.export as WordbookExportFormat;
      try {
        const data = await sendMessage<string>(MessageType.EXPORT_WORDS, format);
        if (!active) return;
        const blob = new Blob([data], { type: 'text/plain;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `glean-wordbook.${format === 'anki' ? 'txt' : format}`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      } catch (error) { if (active) showError(container, error); }
      finally { if (active) button.disabled = false; }
    }),
  );

  // Review button
  container.querySelector('#btn-review')!.addEventListener('click', async () => {
    const button = container.querySelector('#btn-review') as HTMLButtonElement;
    if (button.disabled) return; button.disabled = true; clearError(container);
    try {
    const reviewWords = await sendMessage<WordEntry[]>(MessageType.GET_REVIEW_WORDS);
    if (!active) return;
    if (reviewWords.length === 0) {
      await updateReviewBadge();
      return;
    }
    startReview(reviewWords);
    } catch (error) { if (active) showError(container, error); }
    finally { if (active) button.disabled = false; }
  });

  // ====== Interactive Review (Duolingo-style) ======

  type QuestionType = 'chooseTranslation' | 'chooseWord' | 'fillBlank' | 'spelling';

  interface Question {
    word: WordEntry;
    type: QuestionType;
    isRetry: boolean;
  }

  function shuffle<T>(arr: T[]): T[] {
    const a = [...arr];
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  function generateOptions(correct: string, pool: string[]): string[] {
    const others = [...new Set(pool)].filter((s) => s !== correct);
    // Use as many distractors as available, up to 3 (for 4 total options)
    const maxDistractors = Math.min(others.length, 3);
    const picked = shuffle(others).slice(0, maxDistractors);
    return shuffle([correct, ...picked]);
  }

  // Check if wordbook has enough entries for choice questions (need at least 2 options)
  function canMakeChoiceQuestion(type: QuestionType, word: WordEntry): boolean {
    if (type === 'chooseTranslation') return words.some(w => w.translation !== word.translation);
    if (type === 'chooseWord') return words.some(w => w.word !== word.word);
    return true;
  }

  function pickQuestionType(repetitions: number): QuestionType {
    const r = Math.random();
    if (repetitions <= 1) {
      return r < 0.8 ? 'chooseTranslation' : 'chooseWord';
    } else if (repetitions <= 3) {
      if (r < 0.4) return 'chooseWord';
      if (r < 0.8) return 'fillBlank';
      return 'spelling';
    } else {
      return r < 0.3 ? 'fillBlank' : 'spelling';
    }
  }

  function buildQuestions(selected: WordEntry[], practiceOnly: boolean): Question[] {
    const questions: Question[] = selected.map((word) => {
      let type = pickQuestionType(word.repetitions);
      // Choice questions need at least 2 words in wordbook for distractors
      if (!canMakeChoiceQuestion(type, word)) {
        type = 'spelling';
      }
      // fillBlank requires context containing the word
      if (type === 'fillBlank' && (!word.context || !word.context.toLowerCase().includes(word.word.toLowerCase()))) {
        type = 'spelling';
      }
      return { word, type, isRetry: practiceOnly };
    });
    return shuffle(questions);
  }

  function checkAnswer(input: string, expected: string): boolean {
    return input.trim().toLowerCase() === expected.trim().toLowerCase();
  }

  function startReview(reviewWords: WordEntry[], practiceOnly = false) {
    stopReview?.();
    let running = true;
    const timers = new Set<ReturnType<typeof setTimeout>>();
    const alive = () => active && running;
    stopReview = () => { running = false; timers.forEach(timer => clearTimeout(timer)); timers.clear(); };
    function schedule(delay: number, callback: () => void) {
      const timer = setTimeout(() => { timers.delete(timer); if (alive()) callback(); }, delay); timers.add(timer);
    }
    const panel = container.querySelector('#review-panel') as HTMLElement;
    const mainCard = container.querySelector('.card') as HTMLElement;
    mainCard.style.display = 'none';
    panel.style.display = 'block';

    const selected = reviewWords.slice(0, 15);
    const questions = buildQuestions(selected, practiceOnly);
    let currentIndex = 0;
    let combo = 0;
    let maxCombo = 0;
    const wrongSet = new Set<string>(); // word IDs that had at least one wrong answer
    const retryQueue: Question[] = [];
    let answered = false;

    function totalQuestions() {
      return questions.length;
    }

    function renderQuestion() {
      if (!alive()) return;
      if (currentIndex >= questions.length) {
        // Append retry queue if any
        if (retryQueue.length > 0) {
          questions.push(...retryQueue.splice(0));
        }
        if (currentIndex >= questions.length) {
          renderSummary();
          return;
        }
      }

      answered = false;
      const q = questions[currentIndex];
      const progressPercent = Math.min(100, Math.round((currentIndex / totalQuestions()) * 100));
      const isRetryRound = q.isRetry;

      panel.innerHTML = `
        <div style="display:flex;align-items:center;gap:12px;margin-bottom:20px;">
          <button class="btn btn-secondary btn-sm" id="btn-exit-review" style="flex-shrink:0;">✕</button>
          <div style="flex:1;height:8px;background:var(--border);border-radius:4px;overflow:hidden;">
            <div id="progress-fill" style="height:100%;background:${isRetryRound ? '#f59e0b' : 'var(--primary)'};border-radius:4px;transition:width 0.4s ease;width:${progressPercent}%;"></div>
          </div>
          <span style="font-size:13px;color:var(--text-secondary);flex-shrink:0;">${currentIndex + 1}/${questions.length}</span>
        </div>
        ${isRetryRound ? '<div style="text-align:center;margin-bottom:8px;font-size:13px;color:#f59e0b;font-weight:600;">🔄 错题重试</div>' : ''}
        ${combo >= 3 ? `<div style="text-align:center;margin-bottom:8px;font-size:14px;color:#f59e0b;font-weight:600;">🔥 连续 ${combo} 题正确！</div>` : ''}
        <div class="card" id="question-card" style="min-height:240px;display:flex;flex-direction:column;justify-content:center;"></div>
        <div id="feedback-banner" style="display:none;margin-top:12px;padding:12px 16px;border-radius:8px;font-weight:600;font-size:15px;text-align:center;"></div>
      `;

      const questionCard = panel.querySelector('#question-card') as HTMLElement;
      renderQuestionContent(q, questionCard);

      panel.querySelector('#btn-exit-review')!.addEventListener('click', exitReview);
    }

    function renderQuestionContent(q: Question, card: HTMLElement) {
      switch (q.type) {
        case 'chooseTranslation':
          renderChooseTranslation(q, card);
          break;
        case 'chooseWord':
          renderChooseWord(q, card);
          break;
        case 'fillBlank':
          renderFillBlank(q, card);
          break;
        case 'spelling':
          renderSpelling(q, card);
          break;
      }
    }

    function renderChooseTranslation(q: Question, card: HTMLElement) {
      const options = generateOptions(
        q.word.translation,
        words.map((w) => w.translation),
      );
      card.innerHTML = `
        <div style="text-align:center;margin-bottom:8px;font-size:13px;color:var(--text-secondary);">选择正确的翻译</div>
        <div style="text-align:center;font-size:28px;font-weight:700;color:var(--text-primary);margin-bottom:8px;">${esc(q.word.word)}</div>
        ${q.word.phonetic ? `<div style="text-align:center;font-size:14px;color:var(--text-secondary);margin-bottom:20px;">${esc(q.word.phonetic)}</div>` : '<div style="margin-bottom:20px;"></div>'}
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;max-width:500px;margin:0 auto;">
          ${options.map((opt, i) => `<button class="btn btn-secondary option-btn" data-index="${i}" style="padding:12px;font-size:15px;text-align:center;white-space:normal;word-break:break-word;">${esc(opt)}</button>`).join('')}
        </div>
      `;
      card.querySelectorAll('.option-btn').forEach((btn, index) => {
        (btn as HTMLElement).dataset.value = options[index];
        btn.addEventListener('click', () => {
          if (answered) return;
          const value = (btn as HTMLElement).dataset.value!;
          handleChoiceAnswer(value, q.word.translation, card, q);
        });
      });
    }

    function renderChooseWord(q: Question, card: HTMLElement) {
      const options = generateOptions(
        q.word.word,
        words.map((w) => w.word),
      );
      card.innerHTML = `
        <div style="text-align:center;margin-bottom:8px;font-size:13px;color:var(--text-secondary);">选择正确的单词</div>
        <div style="text-align:center;font-size:22px;font-weight:600;color:var(--text-primary);margin-bottom:20px;">${esc(q.word.translation)}</div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;max-width:500px;margin:0 auto;">
          ${options.map((opt, i) => `<button class="btn btn-secondary option-btn" data-index="${i}" style="padding:12px;font-size:15px;text-align:center;white-space:normal;word-break:break-word;">${esc(opt)}</button>`).join('')}
        </div>
      `;
      card.querySelectorAll('.option-btn').forEach((btn, index) => {
        (btn as HTMLElement).dataset.value = options[index];
        btn.addEventListener('click', () => {
          if (answered) return;
          const value = (btn as HTMLElement).dataset.value!;
          handleChoiceAnswer(value, q.word.word, card, q);
        });
      });
    }

    function renderFillBlank(q: Question, card: HTMLElement) {
      const ctx = q.word.context || '';
      const regex = new RegExp(q.word.word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi');
      const blankedContext = ctx.replace(regex, '____');
      card.innerHTML = `
        <div style="text-align:center;margin-bottom:8px;font-size:13px;color:var(--text-secondary);">填写空缺的单词</div>
        <div style="text-align:center;font-size:16px;color:var(--text-primary);margin-bottom:8px;line-height:1.8;max-width:500px;margin-left:auto;margin-right:auto;font-style:italic;">"${esc(blankedContext)}"</div>
        <div style="text-align:center;font-size:13px;color:var(--text-secondary);margin-bottom:20px;">${esc(q.word.translation)}</div>
        <div style="display:flex;justify-content:center;gap:8px;max-width:400px;margin:0 auto;">
          <input id="fill-input" class="form-input" type="text" placeholder="输入单词..." autocomplete="off" style="flex:1;text-align:center;font-size:16px;" />
          <button class="btn btn-primary" id="fill-submit">确认</button>
        </div>
      `;
      const input = card.querySelector('#fill-input') as HTMLInputElement;
      const submitBtn = card.querySelector('#fill-submit') as HTMLButtonElement;
      input.focus();
      const doSubmit = () => {
        if (answered) return;
        handleInputAnswer(input.value, q.word.word, input, q);
      };
      submitBtn.addEventListener('click', doSubmit);
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') doSubmit();
      });
    }

    function renderSpelling(q: Question, card: HTMLElement) {
      card.innerHTML = `
        <div style="text-align:center;margin-bottom:8px;font-size:13px;color:var(--text-secondary);">拼写单词</div>
        <div style="text-align:center;font-size:22px;font-weight:600;color:var(--text-primary);margin-bottom:8px;">${esc(q.word.translation)}</div>
        ${q.word.phonetic ? `<div style="text-align:center;font-size:14px;color:var(--text-secondary);margin-bottom:20px;">${esc(q.word.phonetic)}</div>` : '<div style="margin-bottom:20px;"></div>'}
        <div style="display:flex;justify-content:center;gap:8px;max-width:400px;margin:0 auto;">
          <input id="spell-input" class="form-input" type="text" placeholder="输入英文单词..." autocomplete="off" style="flex:1;text-align:center;font-size:16px;" />
          <button class="btn btn-primary" id="spell-submit">确认</button>
        </div>
      `;
      const input = card.querySelector('#spell-input') as HTMLInputElement;
      const submitBtn = card.querySelector('#spell-submit') as HTMLButtonElement;
      input.focus();
      const doSubmit = () => {
        if (answered) return;
        handleInputAnswer(input.value, q.word.word, input, q);
      };
      submitBtn.addEventListener('click', doSubmit);
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') doSubmit();
      });
    }

    function handleChoiceAnswer(selected: string, correct: string, card: HTMLElement, q: Question) {
      answered = true;
      const isCorrect = selected === correct;
      // Highlight options
      card.querySelectorAll('.option-btn').forEach((btn) => {
        const val = (btn as HTMLElement).dataset.value!;
        const el = btn as HTMLButtonElement;
        el.disabled = true;
        if (val === correct) {
          el.style.background = '#10b981';
          el.style.borderColor = '#10b981';
          el.style.color = '#fff';
        } else if (val === selected && !isCorrect) {
          el.style.background = '#ef4444';
          el.style.borderColor = '#ef4444';
          el.style.color = '#fff';
        }
      });
      processAnswer(isCorrect, correct, q);
    }

    function handleInputAnswer(input: string, correct: string, inputEl: HTMLInputElement, q: Question) {
      answered = true;
      const isCorrect = checkAnswer(input, correct);
      inputEl.disabled = true;
      inputEl.style.borderColor = isCorrect ? '#10b981' : '#ef4444';
      inputEl.style.background = isCorrect ? '#f0fdf4' : '#fef2f2';
      inputEl.style.color = isCorrect ? '#15803d' : '#b91c1c';
      inputEl.style.fontWeight = '600';
      inputEl.style.opacity = '1';
      inputEl.style.setProperty('-webkit-text-fill-color', isCorrect ? '#15803d' : '#b91c1c');
      const submitBtn = inputEl.parentElement?.querySelector('button') as HTMLButtonElement;
      if (submitBtn) submitBtn.disabled = true;
      processAnswer(isCorrect, correct, q);
    }

    async function processAnswer(isCorrect: boolean, correctAnswer: string, q: Question) {
      const banner = panel.querySelector('#feedback-banner') as HTMLElement;
      banner.style.display = 'block';
      if (!q.isRetry) {
        banner.textContent = '正在保存复习结果…';
        try { await sendMessage(MessageType.REVIEW_WORD, { id: q.word.id, quality: isCorrect ? 5 : 1 }); }
        catch (error) {
          if (!alive()) return;
          banner.replaceChildren(); banner.style.color = 'var(--danger)';
          const message = document.createElement('span'); message.textContent = `保存失败：${error instanceof Error ? error.message : String(error)} `;
          const retry = document.createElement('button'); retry.className = 'btn btn-secondary btn-sm'; retry.textContent = '重试保存';
          retry.addEventListener('click', () => { retry.disabled = true; void processAnswer(isCorrect, correctAnswer, q); });
          banner.append(message, retry); return;
        }
      }
      if (!alive()) return;

      if (isCorrect) {
        combo++;
        if (combo > maxCombo) maxCombo = combo;
        banner.style.background = '#f0fdf4';
        banner.style.color = '#15803d';
        banner.style.border = '1px solid #bbf7d0';
        banner.textContent = combo >= 3 ? `✓ 正确！ 🔥 连续 ${combo} 题` : '✓ 正确！';

        schedule(1500, () => {
          currentIndex++;
          renderQuestion();
        });
      } else {
        combo = 0;
        wrongSet.add(q.word.id);
        banner.style.background = '#fef2f2';
        banner.style.color = '#b91c1c';
        banner.style.border = '1px solid #fecaca';
        banner.innerHTML = `✗ 正确答案: <strong>${esc(correctAnswer)}</strong><span style="font-size:12px;font-weight:400;margin-left:8px;opacity:0.7;">（稍后会再次出现）</span>`;

        // Add retry with a different question type
        const retryType = pickRetryType(q.type, q.word);
        retryQueue.push({ word: q.word, type: retryType, isRetry: true });

        schedule(2500, () => {
          currentIndex++;
          renderQuestion();
        });
      }
    }

    function pickRetryType(originalType: QuestionType, word: WordEntry): QuestionType {
      const types: QuestionType[] = ['chooseTranslation', 'chooseWord', 'fillBlank', 'spelling'];
      const candidates = types.filter((t) => {
        if (t === originalType) return false;
        if (!canMakeChoiceQuestion(t, word)) return false;
        if (t === 'fillBlank' && (!word.context || !word.context.toLowerCase().includes(word.word.toLowerCase())))
          return false;
        return true;
      });
      return candidates.length > 0 ? candidates[Math.floor(Math.random() * candidates.length)] : 'spelling';
    }

    function renderSummary() {
      // Per-word stats: unique words count
      const totalWords = selected.length;
      const wrongWords = selected.filter((w) => wrongSet.has(w.id));
      const correctWords = totalWords - wrongWords.length;
      const accuracy = totalWords > 0 ? Math.round((correctWords / totalWords) * 100) : 0;
      let encouragement: string;
      if (accuracy >= 90) encouragement = '太棒了！';
      else if (accuracy >= 70) encouragement = '做得不错！';
      else encouragement = '继续加油！';

      const wrongListHTML =
        wrongWords.length > 0
          ? `
        <div style="margin-top:24px;text-align:left;">
          <div style="font-size:15px;font-weight:600;color:#ef4444;margin-bottom:12px;">📝 错题本（${wrongWords.length} 个）</div>
          <div style="border:1px solid var(--border);border-radius:8px;overflow:hidden;">
            ${wrongWords
              .map(
                (w, i) => `
              <div style="display:flex;justify-content:space-between;align-items:center;padding:10px 14px;${i < wrongWords.length - 1 ? 'border-bottom:1px solid var(--border);' : ''}">
                <div>
                  <span style="font-weight:600;color:var(--text-primary);">${esc(w.word)}</span>
                  ${w.phonetic ? `<span style="font-size:12px;color:var(--text-secondary);margin-left:6px;">${esc(w.phonetic)}</span>` : ''}
                </div>
                <span style="font-size:14px;color:var(--text-secondary);">${esc(w.translation)}</span>
              </div>`,
              )
              .join('')}
          </div>
        </div>`
          : '';

      panel.innerHTML = `
        <h1 class="page-title">复习完成!</h1>
        <div class="card review-summary-card" style="text-align:center;padding:40px;">
          <div style="font-size:48px;margin-bottom:12px;">🎉</div>
          <div style="font-size:48px;font-weight:800;color:var(--primary);margin-bottom:4px;">${accuracy}%</div>
          <div style="font-size:16px;color:var(--text-secondary);margin-bottom:24px;">正确率（按单词）</div>
          <div style="font-size:20px;font-weight:600;color:var(--text-primary);margin-bottom:24px;">${encouragement}</div>
          <div class="review-summary-stats" style="display:flex;justify-content:center;gap:32px;margin-bottom:24px;">
            <div style="text-align:center;">
              <div style="font-size:28px;font-weight:700;color:#10b981;">${correctWords}</div>
              <div style="font-size:12px;color:var(--text-secondary);">一次通过</div>
            </div>
            <div style="text-align:center;">
              <div style="font-size:28px;font-weight:700;color:#ef4444;">${wrongWords.length}</div>
              <div style="font-size:12px;color:var(--text-secondary);">出过错</div>
            </div>
            <div style="text-align:center;">
              <div style="font-size:28px;font-weight:700;color:#f59e0b;">${maxCombo}</div>
              <div style="font-size:12px;color:var(--text-secondary);">最长连续</div>
            </div>
          </div>
          ${wrongListHTML}
          <div class="review-summary-actions" style="display:flex;justify-content:center;gap:12px;margin-top:24px;">
            ${wrongWords.length > 0 ? '<button class="btn btn-danger" id="btn-retry-wrong" style="min-width:140px;">只复习错题</button>' : ''}
            <button class="btn btn-primary" id="btn-back-to-wordbook" style="min-width:140px;">返回生词本</button>
          </div>
        </div>
      `;

      if (wrongWords.length > 0) {
        panel.querySelector('#btn-retry-wrong')!.addEventListener('click', () => {
          startReview(wrongWords, true);
        });
      }
      panel.querySelector('#btn-back-to-wordbook')!.addEventListener('click', exitReview);
    }

    function exitReview() {
      stopReview?.();
      panel.style.display = 'none';
      mainCard.style.display = 'block';
      void loadWords().catch(error => { if (active) showError(container, error); });
    }

    renderQuestion();
  }

  void loadWords().catch(error => { if (active) showError(container, error); });
  return () => { active = false; stopReview?.(); };
}

function esc(s: string): string {
  const d = document.createElement('div');
  d.textContent = s;
  return d.innerHTML;
}
