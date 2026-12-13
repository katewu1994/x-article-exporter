const DB_NAME = 'x-article-exporter';
function openDB() {
  return new Promise((resolve,reject) => {
    const req = indexedDB.open(DB_NAME,1);
    req.onupgradeneeded = () => req.result.createObjectStore('captures',{keyPath:'id'});
    req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error);
  });
}
async function saveCapture(capture) {
  const db = await openDB();
  try { await new Promise((resolve,reject) => {
    const tx = db.transaction('captures','readwrite'), store = tx.objectStore('captures');
    const cursor = store.openCursor(); cursor.onsuccess = () => { const c = cursor.result; if(c) { if(Date.now()-c.value.savedAt > 86400000) c.delete(); c.continue(); } };
    store.put(capture); tx.oncomplete = resolve; tx.onerror = () => reject(tx.error); tx.onabort = () => reject(tx.error);
  }); } finally { db.close(); }
}
async function readCapture(id) {
  const db = await openDB();
  try { return await new Promise((resolve,reject) => { const req = db.transaction('captures','readonly').objectStore('captures').get(id); req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error); }); } finally { db.close(); }
}
