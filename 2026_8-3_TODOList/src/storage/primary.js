'use strict';

// One state record is the committed pointer. Data, revision and the previous
// snapshot are written in the same transaction; v1/v2 localStorage is never erased.
const PrimaryStore = (() => {
  let opening;
  function open() {
    if (!globalThis.indexedDB) return Promise.reject(new Error('浏览器不支持事务存储，原数据未改动；请换用支持 IndexedDB 的浏览器'));
    if (!opening) opening = new Promise((resolve, reject) => {
      let blocked = false;
      const request = indexedDB.open('flowtask-primary', 1);
      request.onupgradeneeded = () => {
        request.result.createObjectStore('state', { keyPath: 'id' });
        request.result.createObjectStore('recovery', { keyPath: 'id' });
      };
      request.onerror = () => { opening = null; reject(request.error); };
      request.onblocked = () => { blocked = true; opening = null; reject(new Error('其他页面阻止存储升级，请关闭旧页面后重试')); };
      request.onsuccess = () => {
        const db = request.result;
        if (blocked) { db.close(); return; }
        db.onversionchange = () => { db.close(); opening = null; };
        resolve(db);
      };
    });
    return opening;
  }
  function check(record) {
    if (!record || record.schemaVersion !== 3 || !Number.isSafeInteger(record.revision) || record.revision < 1 || !Array.isArray(record.data?.tasks)) {
      throw new Error('主库版本或结构不兼容，请保留数据并使用匹配版本打开');
    }
    return record;
  }
  async function read() {
    const db = await open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction('state', 'readonly');
      const request = tx.objectStore('state').get('current');
      tx.oncomplete = () => { try { resolve(request.result ? check(request.result) : null); } catch (error) { reject(error); } };
      tx.onabort = () => reject(tx.error || new Error('读取主库失败'));
    });
  }
  async function initialize(data, legacy, requireEmpty = false) {
    const db = await open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(['state', 'recovery'], 'readwrite');
      const store = tx.objectStore('state');
      const request = store.get('current');
      let result, failure;
      request.onsuccess = () => {
        try {
          if (request.result) {
            if (requireEmpty) throw new Error('其他页面已建立主库，请刷新后重新预览');
            result = check(request.result); return;
          }
          result = { id: 'current', schemaVersion: 3, revision: 1,
            data: { ...data, meta: { ...data.meta, version: 3 } }, legacy,
            committedAt: new Date().toISOString() };
          check(result);
          const recovery = tx.objectStore('recovery');
          if (requireEmpty) recovery.put({ id: 'manual-import', raw: legacy.raw, sourceKey: legacy.key });
          else recovery.add({ id: 'original', raw: legacy.raw, sourceKey: legacy.key });
          store.add(result);
        } catch (error) { failure = error; tx.abort(); }
      };
      tx.oncomplete = () => resolve(result);
      tx.onabort = () => reject(failure || tx.error || new Error('迁移事务已回滚，原库未改动'));
    });
  }
  async function commit(base, candidate, merge, validate, expectedRevision = null) {
    const db = await open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(['state', 'recovery'], 'readwrite');
      const store = tx.objectStore('state');
      const request = store.get('current');
      let result, failure;
      request.onsuccess = () => {
        try {
          const current = check(request.result);
          if (expectedRevision !== null && current.revision !== expectedRevision) throw new Error('数据已变化，请重新预览后确认');
          const data = expectedRevision === null ? merge(base, candidate, current.data) : candidate;
          validate(data);
          result = { ...current, data: { ...data, meta: { ...data.meta, version: 3 } }, revision: current.revision + 1, committedAt: new Date().toISOString() };
          check(result);
          tx.objectStore('recovery').put({ id: 'previous', raw: JSON.stringify(current.data), revision: current.revision });
          store.put(result);
        } catch (error) { failure = error; tx.abort(); }
      };
      tx.oncomplete = () => resolve(result);
      tx.onabort = () => reject(failure || tx.error || new Error('保存事务已回滚，请检查存储空间'));
    });
  }
  async function recovery() {
    const db = await open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction('recovery', 'readonly');
      const request = tx.objectStore('recovery').getAll();
      tx.oncomplete = () => resolve(request.result);
      tx.onabort = () => reject(tx.error || new Error('无法读取恢复原文'));
    });
  }
  return { read, initialize, commit, recovery };
})();
