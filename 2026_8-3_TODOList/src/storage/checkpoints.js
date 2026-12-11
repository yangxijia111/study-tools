'use strict';

// Transactional recovery snapshots. The primary v2 store is deliberately not
// switched until every mutation can await an IndexedDB commit.
const Checkpoints = (() => {
  let opening;
  function open() {
    if (!globalThis.indexedDB) return Promise.reject(new Error('此浏览器不支持本地事务备份，请使用 JSON 导出'));
    if (!opening) opening = new Promise((resolve, reject) => {
      let blocked = false;
      const request = indexedDB.open('flowtask-checkpoints', 1);
      request.onupgradeneeded = () => {
        const db = request.result;
        db.createObjectStore('snapshots', { keyPath: 'id' });
        db.createObjectStore('index', { keyPath: 'id' });
      };
      request.onerror = () => { opening = null; reject(request.error); };
      request.onblocked = () => { blocked = true; opening = null; reject(new Error('其他页面阻止备份库升级，请关闭旧页面后重试')); };
      request.onsuccess = () => {
        const db = request.result;
        if (blocked) { db.close(); return; }
        db.onversionchange = () => { db.close(); opening = null; };
        resolve(db);
      };
    });
    return opening;
  }
  async function create(raw, reason = 'manual') {
    if (typeof raw !== 'string') throw new Error('备份内容无效');
    let data;
    try { data = JSON.parse(raw); } catch { data = null; }
    const valid = !!data && Array.isArray(data.tasks);
    const db = await open();
    const id = crypto.randomUUID();
    const summary = { id, createdAt: new Date().toISOString(), reason,
      valid, taskCount: valid ? data.tasks.length : 0,
      completedCount: valid ? data.tasks.filter(t => t?.status === 'completed').length : 0,
      deadlineCount: Array.isArray(data?.deadlines) ? data.deadlines.length : 0 };
    return new Promise((resolve, reject) => {
      const tx = db.transaction(['snapshots', 'index'], 'readwrite');
      tx.oncomplete = () => resolve(summary);
      tx.onabort = () => reject(tx.error || new Error('备份事务已回滚'));
      tx.objectStore('snapshots').add({ id, raw, schemaVersion: 1 });
      tx.objectStore('index').add(summary);
    });
  }
  async function list() {
    const db = await open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction('index', 'readonly');
      const request = tx.objectStore('index').getAll();
      tx.oncomplete = () => resolve(request.result.sort((a,b) => b.createdAt.localeCompare(a.createdAt)));
      tx.onabort = () => reject(tx.error || new Error('无法读取备份列表'));
    });
  }
  async function read(id) {
    const db = await open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction('snapshots', 'readonly');
      const request = tx.objectStore('snapshots').get(id);
      tx.oncomplete = () => request.result ? resolve(request.result.raw) : reject(new Error('备份不存在'));
      tx.onabort = () => reject(tx.error || new Error('无法读取备份'));
    });
  }
  return { create, list, read };
})();
