// Resolve operations only after the owning transaction has committed.
export function openDB(dbName: string, storeName: string, version = 1, keyPath = 'key'): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(dbName, version);
    let blocked = false;
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(storeName)) request.result.createObjectStore(storeName, { keyPath });
    };
    request.onsuccess = () => { if (blocked) request.result.close(); else resolve(request.result); };
    request.onerror = () => reject(request.error ?? new Error('无法打开本地数据库'));
    request.onblocked = () => { blocked = true; reject(new Error('数据库升级被其他页面阻止，请关闭旧页面后重试')); };
  });
}

function requestInTransaction<T>(db: IDBDatabase, storeName: string, mode: IDBTransactionMode,
  action: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, mode);
    let result: T;
    tx.oncomplete = () => resolve(result);
    tx.onabort = () => reject(tx.error ?? new Error('本地数据事务已中止'));
    tx.onerror = () => reject(tx.error ?? new Error('本地数据事务失败'));
    const request = action(tx.objectStore(storeName));
    request.onsuccess = () => { result = request.result; };
    request.onerror = () => reject(request.error ?? new Error('本地数据操作失败'));
  });
}

export function dbGet<T>(db: IDBDatabase, storeName: string, key: string): Promise<T | undefined> {
  return requestInTransaction(db, storeName, 'readonly', store => store.get(key));
}
export async function dbPut<T>(db: IDBDatabase, storeName: string, value: T): Promise<void> {
  await requestInTransaction(db, storeName, 'readwrite', store => store.put(value));
}
export async function dbDelete(db: IDBDatabase, storeName: string, key: string): Promise<void> {
  await requestInTransaction(db, storeName, 'readwrite', store => store.delete(key));
}
export function dbGetAll<T>(db: IDBDatabase, storeName: string): Promise<T[]> {
  return requestInTransaction(db, storeName, 'readonly', store => store.getAll());
}
export async function dbClear(db: IDBDatabase, storeName: string): Promise<void> {
  await requestInTransaction(db, storeName, 'readwrite', store => store.clear());
}
