import type { TranslationResult } from '@shared/types';
import { isSingleWord } from '@shared/text';

/** UI label translations keyed by target language prefix */
const UI_LABELS: Record<string, Record<string, string>> = {
  zh: {
    translating: '翻译中...',
    loading: '加载中...',
    noExplanation: '暂无解读',
    noExamples: '暂无例句',
    aiExplanation: 'AI 解读',
    grammar: '语法解析',
    examples: '例句',
  },
  ko: {
    translating: '번역 중...',
    loading: '로딩 중...',
    noExplanation: '해설 없음',
    noExamples: '예문 없음',
    aiExplanation: 'AI 해설',
    grammar: '문법 분석',
    examples: '예문',
  },
  ja: {
    translating: '翻訳中...',
    loading: '読み込み中...',
    noExplanation: '解説なし',
    noExamples: '例文なし',
    aiExplanation: 'AI 解説',
    grammar: '文法解析',
    examples: '例文',
  },
  en: {
    translating: 'Translating...',
    loading: 'Loading...',
    noExplanation: 'No explanation',
    noExamples: 'No examples',
    aiExplanation: 'AI Explanation',
    grammar: 'Grammar Analysis',
    examples: 'Examples',
  },
};

const DEFAULT_LABELS = UI_LABELS.en;

function getLabels(targetLang: string): Record<string, string> {
  // Match by prefix: "zh-CN" → "zh", "ko" → "ko", etc.
  const prefix = targetLang.split('-')[0].toLowerCase();
  return UI_LABELS[prefix] ?? DEFAULT_LABELS;
}

/**
 * Check if the original text is a single word (same logic as in ai.ts).
 * Used to decide which UI sections to show.
 */
function isSentence(text: string): boolean {
  return !isSingleWord(text);
}

export function renderPanel(
  result: TranslationResult | null,
  loading: boolean,
  error: string | null,
  targetLang = 'zh-CN',
): string {
  const L = getLabels(targetLang);

  if (error) {
    return `<div class="glean-error">${esc(error)}</div>`;
  }

  if (loading && !result) {
    return `<div class="glean-loading"><div class="glean-spinner"></div><span>${L.translating}</span></div>`;
  }

  if (!result) {
    return '';
  }

  const streaming = loading; // result exists + still loading = streaming
  const sentenceMode = isSentence(result.original);

  let html = '';

  // ===== 翻译区 =====
  html += renderTranslationSection(
    result.original,
    result.translation,
    streaming,
    L,
    result.phonetic,
    result.partOfSpeech,
  );

  // ===== AI 解读 / 语法解析区 =====
  const explanation = result.explanation;
  html += `<div class="glean-section${sentenceMode ? ' glean-section-last' : ''}">`;
  html += `<div class="glean-section-title">${sentenceMode ? L.grammar : L.aiExplanation}</div>`;
  if (explanation) {
    html += `<div class="glean-ai-content">${esc(explanation)}</div>`;
  } else if (streaming) {
    html += `<div class="glean-muted">${L.loading}</div>`;
  } else {
    html += `<div class="glean-muted">${L.noExplanation}</div>`;
  }
  html += `</div>`;

  // ===== 例句区（仅单词模式显示）=====
  if (!sentenceMode) {
    const examples = result.examples;
    html += `<div class="glean-section glean-section-last">`;
    html += `<div class="glean-section-title">${L.examples}</div>`;
    if (examples && examples.length > 0) {
      html += examples
        .map((ex, i) => {
          const lines = ex.split('\n');
          const original = lines[0] ?? '';
          const translation = lines[1] ?? '';
          let exHtml = `<div class="glean-example">`;
          exHtml += `<div class="glean-example-original"><span class="glean-example-num">${i + 1}.</span> ${esc(original)}</div>`;
          if (translation) {
            exHtml += `<div class="glean-example-trans">${esc(translation)}</div>`;
          }
          exHtml += `</div>`;
          return exHtml;
        })
        .join('');
    } else if (streaming) {
      html += `<div class="glean-muted">${L.loading}</div>`;
    } else {
      html += `<div class="glean-muted">${L.noExamples}</div>`;
    }
    html += `</div>`;
  }

  // Streaming indicator at the bottom
  if (streaming) {
    html += `<div class="glean-loading glean-loading-inline"><div class="glean-spinner glean-spinner-sm"></div></div>`;
  }

  return html;
}

function esc(str: string): string {
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}

function normalizePhonetic(value = ''): string {
  return value.trim().replace(/^\/+|\/+$/g, '').trim();
}

/** Split text into paragraphs by newlines (single or double) */
function splitParagraphs(text: string): string[] {
  return text.split(/\n+/).map(s => s.trim()).filter(Boolean);
}

/** Escape HTML and convert newlines to <br> to preserve paragraph structure */
function escBr(str: string): string {
  return str.split('\n').map(esc).join('<br>');
}

/**
 * Render the translation section.
 * For multi-paragraph text: interleave original and translation paragraphs.
 * For single-paragraph or mismatched counts: fall back to block layout.
 */
function renderTranslationSection(
  original: string,
  translation: string | undefined,
  streaming: boolean,
  L: Record<string, string>,
  phonetic?: string,
  partOfSpeech?: string,
): string {
  let html = '';
  phonetic = normalizePhonetic(phonetic);

  const origParas = splitParagraphs(original);
  const transParas = translation ? splitParagraphs(translation) : [];
  const interleaved = origParas.length > 1 && transParas.length === origParas.length;

  html += `<div class="glean-section">`;

  if (interleaved) {
    // Multi-paragraph interleaved layout
    for (let i = 0; i < origParas.length; i++) {
      html += `<div class="glean-original-text">${esc(origParas[i])}</div>`;
      html += `<div class="glean-translation">${esc(transParas[i])}</div>`;
    }
  } else {
    // Single block layout (original + meta + translation)
    html += `<div class="glean-original-text">${escBr(original)}</div>`;
    if (phonetic || partOfSpeech) {
      html += `<div class="glean-meta">`;
      if (phonetic) html += `<span class="glean-phonetic">/${esc(phonetic)}/</span>`;
      if (partOfSpeech) html += `<span class="glean-pos">${esc(partOfSpeech)}</span>`;
      html += `</div>`;
    }
    if (translation) {
      html += `<div class="glean-translation">${escBr(translation)}</div>`;
    } else if (streaming) {
      html += `<div class="glean-translation glean-muted">${L.translating}</div>`;
    }
  }

  html += `</div>`;
  return html;
}

/**
 * Render streaming plain text progressively as it arrives.
 * Parses the separator-based format and shows sections as they appear,
 * with a typing cursor on the last active section.
 */
export function renderStreamingText(text: string, original: string, targetLang = 'zh-CN'): string {
  const L = getLabels(targetLang);
  let html = '';
  const sentenceMode = isSentence(original);

  // Parse sections from the accumulated text
  const phoneticIdx = text.indexOf('---phonetic---');
  const posIdx = text.indexOf('---pos---');
  const explanationIdx = text.indexOf('---explanation---');
  const examplesIdx = text.indexOf('---examples---');

  // Translation: everything before the first separator
  const firstSep = [phoneticIdx, posIdx, explanationIdx, examplesIdx]
    .filter(i => i >= 0)
    .sort((a, b) => a - b)[0];

  const translation = (firstSep !== undefined ? text.slice(0, firstSep) : text).trim();

  // Track which section is the "last" (still typing)
  const sectionOrder = [
    { idx: phoneticIdx, key: 'phonetic' },
    { idx: posIdx, key: 'pos' },
    { idx: explanationIdx, key: 'explanation' },
    { idx: examplesIdx, key: 'examples' },
  ].filter(s => s.idx >= 0).sort((a, b) => a.idx - b.idx);

  const lastSection = sectionOrder.length > 0 ? sectionOrder[sectionOrder.length - 1].key : 'translation';

  // Helper to get content between a marker and the next marker
  function between(start: number, marker: string): string {
    const after = start + marker.length;
    const nextSeps = [phoneticIdx, posIdx, explanationIdx, examplesIdx]
      .filter(i => i > start)
      .sort((a, b) => a - b);
    const end = nextSeps.length > 0 ? nextSeps[0] : text.length;
    return text.slice(after, end).trim();
  }

  const phonetic = normalizePhonetic(phoneticIdx >= 0 ? between(phoneticIdx, '---phonetic---') : '');
  const pos = posIdx >= 0 ? between(posIdx, '---pos---') : '';
  const explanation = explanationIdx >= 0 ? between(explanationIdx, '---explanation---') : '';
  const examplesRaw = examplesIdx >= 0 ? text.slice(examplesIdx + '---examples---'.length).trim() : '';

  const cursor = '<span class="glean-cursor"></span>';

  // ===== Translation section =====
  const origParas = splitParagraphs(original);
  const isMultiPara = origParas.length > 1;

  html += `<div class="glean-section">`;

  if (isMultiPara && translation) {
    // Multi-paragraph streaming: interleave progressively
    // Use splitParagraphs (same as original) to collapse consecutive newlines
    const transParas = splitParagraphs(translation);
    // Last paragraph is still in-progress if translation doesn't end with a newline
    const lastParaComplete = /\n\s*$/.test(translation);

    for (let i = 0; i < origParas.length; i++) {
      html += `<div class="glean-original-text">${esc(origParas[i])}</div>`;

      if (i < transParas.length) {
        const isLastTransPara = i === transParas.length - 1;
        const isInProgress = isLastTransPara && !lastParaComplete && lastSection === 'translation';

        html += `<div class="glean-translation">${esc(transParas[i])}${isInProgress ? cursor : ''}</div>`;
      } else if (lastSection === 'translation') {
        // Not yet started — show dimmed placeholder
        html += `<div class="glean-translation glean-muted" style="opacity:0.4">${L.translating}</div>`;
      }
    }
  } else {
    // Single paragraph / word mode — original block layout
    html += `<div class="glean-original-text">${esc(original)}</div>`;

    // Show phonetic + pos if available
    if (phonetic || pos) {
      html += `<div class="glean-meta">`;
      if (phonetic) html += `<span class="glean-phonetic">/${esc(phonetic)}/${lastSection === 'phonetic' ? cursor : ''}</span>`;
      if (pos) html += `<span class="glean-pos">${esc(pos)}${lastSection === 'pos' ? cursor : ''}</span>`;
      html += `</div>`;
    }

    if (translation) {
      html += `<div class="glean-translation">${escBr(translation)}${lastSection === 'translation' ? cursor : ''}</div>`;
    } else {
      html += `<div class="glean-translation glean-muted">${L.translating}${lastSection === 'translation' ? cursor : ''}</div>`;
    }
  }

  html += `</div>`;

  // ===== Explanation section =====
  if (explanationIdx >= 0) {
    html += `<div class="glean-section${sentenceMode ? ' glean-section-last' : ''}">`;
    html += `<div class="glean-section-title">${sentenceMode ? L.grammar : L.aiExplanation}</div>`;
    if (explanation) {
      html += `<div class="glean-ai-content">${esc(explanation)}${lastSection === 'explanation' ? cursor : ''}</div>`;
    } else {
      html += `<div class="glean-muted">${L.loading}${lastSection === 'explanation' ? cursor : ''}</div>`;
    }
    html += `</div>`;
  }

  // ===== Examples section (word mode only) =====
  if (!sentenceMode && examplesIdx >= 0) {
    html += `<div class="glean-section glean-section-last">`;
    html += `<div class="glean-section-title">${L.examples}</div>`;
    if (examplesRaw) {
      const parts = examplesRaw.split(/\n---\n/);
      html += parts
        .map((part, i) => {
          const lines = part.trim().split('\n');
          const orig = lines[0] ?? '';
          const trans = lines[1] ?? '';
          let exHtml = `<div class="glean-example">`;
          exHtml += `<div class="glean-example-original"><span class="glean-example-num">${i + 1}.</span> ${esc(orig)}`;
          // Cursor on the last example if examples is the last section
          if (lastSection === 'examples' && i === parts.length - 1 && !trans) {
            exHtml += cursor;
          }
          exHtml += `</div>`;
          if (trans) {
            exHtml += `<div class="glean-example-trans">${esc(trans)}`;
            if (lastSection === 'examples' && i === parts.length - 1) {
              exHtml += cursor;
            }
            exHtml += `</div>`;
          }
          exHtml += `</div>`;
          return exHtml;
        })
        .join('');
    } else {
      html += `<div class="glean-muted">${L.loading}${lastSection === 'examples' ? cursor : ''}</div>`;
    }
    html += `</div>`;
  }

  return html;
}
