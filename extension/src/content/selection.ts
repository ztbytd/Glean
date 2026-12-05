import { isSingleWord } from '@shared/text';

/** Use the actual selection offset so repeated words retain their own sentence. */
export function extractSelectionContext(range: Range): string | undefined {
  const selected = range.toString().trim();
  if (!isSingleWord(selected) || selected.length > 200) return undefined;
  const startElement = range.startContainer.nodeType === Node.TEXT_NODE
    ? range.startContainer.parentElement : range.startContainer as Element;
  const container = startElement?.closest('p, li, td, th, blockquote, h1, h2, h3, h4, h5, h6') || startElement;
  if (!container || !container.contains(range.endContainer)) return undefined;
  const fullText = container.textContent || '';
  const prefix = document.createRange();
  prefix.selectNodeContents(container);
  prefix.setEnd(range.startContainer, range.startOffset);
  const leadingWhitespace = range.toString().length - range.toString().trimStart().length;
  const index = prefix.toString().length + leadingWhitespace;
  const breaks = /[.!?。！？；\n]/;
  let start = index;
  let end = index + selected.length;
  while (start > 0 && !breaks.test(fullText[start - 1])) start--;
  while (end < fullText.length && !breaks.test(fullText[end])) end++;
  if (end - start > 200) {
    start = Math.max(start, index - Math.floor((200 - selected.length) / 2));
    end = Math.min(end, start + 200);
  }
  const sentence = fullText.slice(start, end).trim();
  return sentence && sentence !== selected ? sentence : undefined;
}
