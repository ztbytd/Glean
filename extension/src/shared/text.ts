/** Shared by prompts and popup rendering so the two modes cannot diverge. */
export function isSingleWord(text: string): boolean {
  const value = text.trim();
  if (!value || /\s/.test(value)) return false;
  if (/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(value)) {
    return /^[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]+$/u.test(value)
      && Array.from(value).length <= 4;
  }
  return true;
}

export function isUsableTranslation(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0
    && !/---(?:phonetic|pos|explanation|examples)---/.test(value)
    && !/^\s*(?:<!doctype\b|<html\b)/i.test(value);
}
