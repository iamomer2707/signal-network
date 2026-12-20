// Local-only browser workspace persistence (IndexedDB plaintext or AES-GCM locked vault).
(function () {
  'use strict';

  const DB = 'signal_network_v1';
  const STORE = 'workspaces';

  function openDB() {
    return new Promise((resolve, reject) => {
      if (typeof indexedDB === 'undefined') return reject(new Error('IndexedDB unavailable'));
      const req = indexedDB.open(DB, 1);
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE);
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error('IndexedDB open failed'));
    });
  }

  async function idbGet(key) {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, 'readonly');
      const req = tx.objectStore(STORE).get(key);
      req.onsuccess = () => resolve(req.result ?? null);
      req.onerror = () => reject(req.error);
    });
  }

  async function idbPut(key, val) {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).put(val, key);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => reject(tx.error);
    });
  }

  async function idbDel(key) {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).delete(key);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => reject(tx.error);
    });
  }

  globalThis.SignalStorage = {
    async load(key) {
      try {
        const rec = await idbGet(key);
        if (rec) return rec;
      } catch {}
      try {
        const raw = localStorage.getItem(key + 'data');
        if (raw) return { locked: false, data: JSON.parse(raw) };
      } catch {}
      return null;
    },
    async savePlain(key, data) {
      try { localStorage.removeItem(key + 'data'); } catch {}
      try {
        await idbPut(key, { locked: false, data });
        return { ok: true, backend: 'IndexedDB' };
      } catch {
        try {
          localStorage.setItem(key + 'data', JSON.stringify(data));
          return { ok: true, backend: 'localStorage' };
        } catch {
          return { ok: false, backend: 'none' };
        }
      }
    },
    async saveLocked(key, data, passphrase) {
      const cipher = await globalThis.NetworkCore.encryptVault(data, passphrase);
      try { localStorage.removeItem(key + 'data'); } catch {}
      await idbPut(key, { locked: true, cipher });
      return { ok: true, backend: 'Encrypted IndexedDB' };
    },
    async unlock(key, passphrase) {
      const rec = await idbGet(key);
      if (!rec?.locked || !rec.cipher) throw new Error('No locked vault found in browser storage.');
      return globalThis.NetworkCore.decryptVault(rec.cipher, passphrase);
    },
    async clear(key) {
      try { localStorage.removeItem(key + 'data'); } catch {}
      try { await idbDel(key); } catch {}
    }
  };
})();
