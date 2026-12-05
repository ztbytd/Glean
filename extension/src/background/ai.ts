import type { AIProvider, TranslationResult } from '@shared/types';
import { isSingleWord, isUsableTranslation } from '@shared/text';
import { MAX_TEXT_LENGTH } from '@shared/constants';
import { requestCompletion } from './transport';
export { isSingleWord } from '@shared/text';

const WORD_SYSTEM_PROMPT = `你是专业语言学习助手。只翻译用户提供的词语，context仅用于理解语境，不翻译上下文。
所有释义、词性、解读和例句翻译使用指定目标语言。释义须简短，但不限制目标语言的字符数。专有名词应提供简短含义说明。
只按以下纯文本格式输出，第一段必须是有效释义，不能为空：
简短释义
---phonetic---
原文音标
---pos---
词性
---explanation---
结合语境的含义、词源、用法辨析和搭配
---examples---
原文例句1
例句翻译1
---
原文例句2
例句翻译2
---
原文例句3
例句翻译3`;

const SENTENCE_SYSTEM_PROMPT = `你是专业翻译助手。翻译用户提供的整个句子或短语，并分析语法。
所有输出使用指定目标语言。保留原文段落，用空行分隔；多段原文按段落编号分析。
第一部分必须是完整译文，不能为空；不输出音标、词性或例句。只按以下格式输出：
完整译文
---explanation---
语法分析：句子结构、时态、从句等。
难点词汇：列出并解释难点词汇。`;

function validateInput(text: string, to: string): void {
  if (typeof text !== 'string' || !text.trim()) throw new Error('待翻译文本不能为空');
  if (text.length > MAX_TEXT_LENGTH) throw new Error(`每次最多翻译 ${MAX_TEXT_LENGTH} 个字符`);
  if (typeof to !== 'string' || !/^[a-z]{2,3}(?:-[a-z0-9]{2,8})*$/i.test(to)) throw new Error('目标语言格式无效');
}

function buildMessages(text: string, to: string, context?: string) {
  validateInput(text, to);
  const word = isSingleWord(text);
  return [
    { role: 'system', content: word ? WORD_SYSTEM_PROMPT : SENTENCE_SYSTEM_PROMPT },
    { role: 'user', content: JSON.stringify(word ? { word: text, targetLanguage: to, context } : { sentence: text, targetLanguage: to }) },
  ];
}

/** Parse only completed responses; partial display is handled by the popup. */
export function parseStreamText(raw: string, original: string, provider: string): TranslationResult {
  if (typeof raw !== 'string') throw new Error('AI 返回了无效的文本格式');
  const text = raw.replace(/\r\n?/g, '\n').trim();
  const markers = ['---phonetic---', '---pos---', '---explanation---', '---examples---'];
  const positions = markers.map(marker => text.indexOf(marker));
  const first = positions.filter(index => index >= 0).sort((a, b) => a - b)[0];
  const translation = (first === undefined ? text : text.slice(0, first)).trim();
  if (!isUsableTranslation(translation)) throw new Error('AI 未返回有效译文，请重试');
  function section(index: number): string | undefined {
    const start = positions[index];
    if (start < 0) return undefined;
    const end = positions.filter(position => position > start).sort((a, b) => a - b)[0] ?? text.length;
    return text.slice(start + markers[index].length, end).trim() || undefined;
  }
  const examples = section(3)?.split(/\n\s*---\s*\n/).map(part => part.trim()).filter(Boolean);
  return { original, translation, phonetic: section(0), partOfSpeech: section(1), explanation: section(2),
    examples: examples?.length ? examples : undefined, provider, timestamp: Date.now() };
}

export async function callAI(provider: AIProvider, text: string, to: string, context?: string, signal?: AbortSignal): Promise<TranslationResult> {
  return parseStreamText(await requestCompletion(provider, buildMessages(text, to, context), false, 2000, signal), text, provider.name);
}

export async function callAIStreaming(provider: AIProvider, text: string, to: string, onChunk: (delta: string) => void, context?: string, signal?: AbortSignal): Promise<TranslationResult> {
  return parseStreamText(await requestCompletion(provider, buildMessages(text, to, context), true, 2000, signal, onChunk), text, provider.name);
}

export async function callAIParagraph(provider: AIProvider, text: string, to: string, signal?: AbortSignal): Promise<string> {
  validateInput(text, to);
  const raw = await requestCompletion(provider, [
    { role: 'system', content: `You are a professional translator. Translate the following text to ${to}. Output only the complete translation, nothing else.` },
    { role: 'user', content: text },
  ], false, 4000, signal);
  if (!isUsableTranslation(raw)) throw new Error('AI 未返回有效译文，请重试');
  return raw.trim();
}

export async function testConnection(provider: AIProvider): Promise<{ ok: boolean; latency: number; error?: string }> {
  const start = Date.now();
  try {
    const raw = await requestCompletion(provider, [{ role: 'user', content: 'Reply with exactly OK.' }], true, 16);
    if (!isUsableTranslation(raw)) throw new Error('接口未返回有效的流式内容');
    return { ok: true, latency: Date.now() - start };
  } catch (error) {
    return { ok: false, latency: Date.now() - start, error: error instanceof Error ? error.message : '连接失败' };
  }
}
