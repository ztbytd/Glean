import type { WordEntry, WordbookExportFormat } from '@shared/types';
import { openDB, dbPut, dbDelete, dbGetAll, dbGet } from '@shared/storage';
import { WORDBOOK_DB_NAME, WORDBOOK_STORE_NAME, SM2_DEFAULTS } from '@shared/constants';

let db: IDBDatabase | null = null;
let pendingMutation: Promise<unknown> = Promise.resolve();

function mutate<T>(operation: () => Promise<T>): Promise<T> {
  const result = pendingMutation.then(operation);
  pendingMutation = result.catch(() => undefined);
  return result;
}

async function getDB(): Promise<IDBDatabase> {
  if (!db) {
    db = await openDB(WORDBOOK_DB_NAME, WORDBOOK_STORE_NAME, 1, 'id');
  }
  return db;
}

function generateId(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

export async function addWord(data: Partial<WordEntry>): Promise<WordEntry> {
  if (!data || typeof data.word !== 'string' || !data.word.trim() || typeof data.translation !== 'string' || !data.translation.trim()) {
    throw new Error('生词与翻译不能为空');
  }
  const database = await getDB();
  const now = Date.now();
  const entry: WordEntry = {
    id: generateId(),
    word: data.word ?? '',
    translation: data.translation ?? '',
    phonetic: data.phonetic,
    context: data.context,
    sourceURL: data.sourceURL,
    tags: data.tags ?? [],
    easeFactor: SM2_DEFAULTS.easeFactor,
    interval: SM2_DEFAULTS.interval,
    repetitions: SM2_DEFAULTS.repetitions,
    nextReview: now, // Available for review immediately
    createdAt: now,
    updatedAt: now,
  };
  await dbPut(database, WORDBOOK_STORE_NAME, entry);
  return entry;
}

export async function removeWord(id: string): Promise<void> {
  await mutate(async () => {
    const database = await getDB();
    await dbDelete(database, WORDBOOK_STORE_NAME, id);
  });
}

export async function getWord(id: string): Promise<WordEntry | undefined> {
  const database = await getDB();
  return dbGet<WordEntry>(database, WORDBOOK_STORE_NAME, id);
}

export async function getAllWords(): Promise<WordEntry[]> {
  const database = await getDB();
  return dbGetAll<WordEntry>(database, WORDBOOK_STORE_NAME);
}

export async function updateWord(id: string, updates: Partial<WordEntry>): Promise<void> {
  await mutate(async () => {
    const database = await getDB();
    const existing = await dbGet<WordEntry>(database, WORDBOOK_STORE_NAME, id);
    if (!existing) return;
    const updated = { ...existing, ...updates, id: existing.id, updatedAt: Date.now() };
    await dbPut(database, WORDBOOK_STORE_NAME, updated);
  });
}

// SM-2 spaced repetition
export function sm2(entry: WordEntry, quality: number): Partial<WordEntry> {
  if (!Number.isInteger(quality) || quality < 0 || quality > 5) throw new Error('复习评分应为 0–5 的整数');
  // quality: 0-5 (0-2 = again, 3 = hard, 4 = good, 5 = easy)
  let { easeFactor, interval, repetitions } = entry;

  if (quality < 3) {
    repetitions = 0;
    interval = 1;
  } else {
    repetitions++;
    if (repetitions === 1) {
      interval = 1;
    } else if (repetitions === 2) {
      interval = 6;
    } else {
      interval = Math.round(interval * easeFactor);
    }
  }

  easeFactor = easeFactor + (0.1 - (5 - quality) * (0.08 + (5 - quality) * 0.02));
  if (easeFactor < 1.3) easeFactor = 1.3;

  return {
    easeFactor,
    interval,
    repetitions,
    nextReview: Date.now() + interval * 24 * 60 * 60 * 1000,
  };
}

export async function getReviewWords(): Promise<WordEntry[]> {
  const all = await getAllWords();
  const now = Date.now();
  return all.filter((w) => w.nextReview <= now);
}

export async function reviewWord(id: string, quality: number): Promise<WordEntry | undefined> {
  return mutate(async () => {
    const database = await getDB();
    const entry = await dbGet<WordEntry>(database, WORDBOOK_STORE_NAME, id);
    if (!entry) return undefined;
    const updates = sm2(entry, quality);
    const updated = { ...entry, ...updates, updatedAt: Date.now() };
    await dbPut(database, WORDBOOK_STORE_NAME, updated);
    return updated;
  });
}

export async function exportWords(format: WordbookExportFormat): Promise<string> {
  const words = await getAllWords();

  switch (format) {
    case 'json':
      return JSON.stringify(words, null, 2);

    case 'csv': {
      const header = 'Word,Translation,Phonetic,Context,Tags,Created';
      const rows = words.map((w) =>
        [w.word, w.translation, w.phonetic ?? '', w.context ?? '', w.tags.join(';'), new Date(w.createdAt).toISOString()]
          .map((v) => `"${v.replace(/"/g, '""')}"`)
          .join(','),
      );
      return [header, ...rows].join('\n');
    }

    case 'anki': {
      // Anki supports quoted TSV fields, including embedded tabs and newlines.
      const field = (value: string) => `"${value.replace(/"/g, '""')}"`;
      return ['#separator:Tab', '#html:false', ...words.map((w) =>
        `${field(w.word)}\t${field(w.translation + (w.phonetic ? ` [${w.phonetic}]` : ''))}`,
      )].join('\n');
    }

    default:
      return JSON.stringify(words, null, 2);
  }
}
