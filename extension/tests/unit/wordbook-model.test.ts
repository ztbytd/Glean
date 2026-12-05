import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { WordEntry } from '@shared/types';
const mocks = vi.hoisted(() => ({ dbGetAll: vi.fn(), dbGet: vi.fn(), dbPut: vi.fn() }));
vi.mock('@shared/storage', () => ({ ...mocks, openDB: vi.fn(async () => ({})), dbDelete: vi.fn() }));
import { sm2, exportWords, reviewWord } from '@background/wordbook';
const entry: WordEntry = { id: 'a', word: 'alpha', translation: '甲', tags: [], createdAt: 1, updatedAt: 1, nextReview: 0, interval: 30, repetitions: 4, easeFactor: 2.5 };

function parseTsv(input: string) {
  const records: string[][] = []; let row: string[] = [], field = '', quoted = false;
  for (let i = 0; i < input.length; i++) {
    const char = input[i];
    if (char === '"') { if (quoted && input[i + 1] === '"') { field += '"'; i++; } else quoted = !quoted; }
    else if (!quoted && (char === '\t' || char === '\n')) { row.push(field); field = ''; if (char === '\n') { records.push(row); row = []; } }
    else field += char;
  }
  row.push(field); records.push(row); return records;
}

describe('wordbook scheduling and export', () => {
  beforeEach(() => { vi.clearAllMocks(); mocks.dbGet.mockResolvedValue(entry); mocks.dbPut.mockResolvedValue(undefined); });
  it('resets forgotten words to one day and rejects invalid quality', () => {
    expect(sm2(entry, 1)).toMatchObject({ repetitions: 0, interval: 1 });
    expect(() => sm2(entry, 7)).toThrow('0–5');
    expect(() => sm2(entry, NaN)).toThrow('0–5');
  });
  it('serializes reviews of the same word', async () => {
    let stored = { ...entry, repetitions: 0, interval: 1 };
    mocks.dbGet.mockImplementation(async () => structuredClone(stored));
    mocks.dbPut.mockImplementation(async (_db, _store, value) => { stored = structuredClone(value); });
    await Promise.all([reviewWord('a', 5), reviewWord('a', 5)]);
    expect(stored).toMatchObject({ repetitions: 2, interval: 6 });
  });
  it('round-trips multiline, tab and quoted Anki fields as one card', async () => {
    const source = { ...entry, word: 'first\nsecond\t"quoted"', translation: '甲\n乙\t"译"', phonetic: 'x"y' };
    mocks.dbGetAll.mockResolvedValue([source]);
    const output = await exportWords('anki');
    expect(output.startsWith('#separator:Tab\n#html:false\n')).toBe(true);
    expect(parseTsv(output.split('\n').slice(2).join('\n'))).toEqual([[source.word, `${source.translation} [${source.phonetic}]`]]);
  });
});
