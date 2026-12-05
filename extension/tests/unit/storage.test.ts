import { describe, expect, it, vi } from 'vitest';
import { dbPut, dbDelete, dbClear } from '@shared/storage';

function transactionFixture() {
  const request: any = { result: undefined };
  const store = { put: vi.fn(() => request), delete: vi.fn(() => request), clear: vi.fn(() => request) };
  const transaction: any = { error: null, objectStore: () => store };
  const db = { transaction: () => transaction } as unknown as IDBDatabase;
  return { request, transaction, db };
}

describe('IndexedDB committed writes', () => {
  it.each(['put', 'delete', 'clear'] as const)('waits for transaction completion for %s', async kind => {
    const f = transactionFixture(); let settled = false;
    const result = kind === 'put' ? dbPut(f.db, 'words', {}) : kind === 'delete' ? dbDelete(f.db, 'words', 'id') : dbClear(f.db, 'words');
    void result.then(() => { settled = true; });
    f.request.onsuccess(); await Promise.resolve();
    expect(settled).toBe(false);
    f.transaction.oncomplete(); await result;
    expect(settled).toBe(true);
  });

  it('rejects when a transaction aborts after its request succeeded', async () => {
    const f = transactionFixture();
    const result = dbPut(f.db, 'words', {});
    const rejection = expect(result).rejects.toThrow('disk full');
    f.request.onsuccess(); f.transaction.error = new Error('disk full'); f.transaction.onabort();
    await rejection;
  });
});
