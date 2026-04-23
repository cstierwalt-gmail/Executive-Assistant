let _db;

function openDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open('gardenDB', 1);
    req.onupgradeneeded = e => {
      const d = e.target.result;
      if (!d.objectStoreNames.contains('plants')) {
        const ps = d.createObjectStore('plants', { keyPath: 'id', autoIncrement: true });
        ps.createIndex('plannedDate', 'plannedDate');
      }
      if (!d.objectStoreNames.contains('photos')) {
        const ph = d.createObjectStore('photos', { keyPath: 'id', autoIncrement: true });
        ph.createIndex('plantId', 'plantId');
        ph.createIndex('takenAt', 'takenAt');
      }
      if (!d.objectStoreNames.contains('waterLogs')) {
        const wl = d.createObjectStore('waterLogs', { keyPath: 'id', autoIncrement: true });
        wl.createIndex('plantId', 'plantId');
        wl.createIndex('wateredAt', 'wateredAt');
      }
    };
    req.onsuccess = e => { _db = e.target.result; resolve(_db); };
    req.onerror = e => reject(e.target.error);
  });
}

function tx(store, mode = 'readonly') {
  return _db.transaction(store, mode).objectStore(store);
}

function dbGet(store, key) {
  return new Promise((resolve, reject) => {
    const req = tx(store).get(key);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function dbGetAll(store, indexName, value) {
  return new Promise((resolve, reject) => {
    const os = tx(store);
    const req = indexName !== undefined ? os.index(indexName).getAll(value) : os.getAll();
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function dbPut(store, data) {
  return new Promise((resolve, reject) => {
    const req = tx(store, 'readwrite').put(data);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function dbDelete(store, key) {
  return new Promise((resolve, reject) => {
    const req = tx(store, 'readwrite').delete(key);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

function dbDeleteByIndex(store, indexName, value) {
  return new Promise((resolve, reject) => {
    const os = tx(store, 'readwrite');
    const req = os.index(indexName).getAllKeys(value);
    req.onsuccess = () => {
      const keys = req.result;
      const os2 = tx(store, 'readwrite');
      let done = 0;
      if (!keys.length) return resolve();
      keys.forEach(k => {
        const r = os2.delete(k);
        r.onsuccess = () => { if (++done === keys.length) resolve(); };
        r.onerror = () => reject(r.error);
      });
    };
    req.onerror = () => reject(req.error);
  });
}
