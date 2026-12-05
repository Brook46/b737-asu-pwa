// library.js — the manuals kept on this iPad (IndexedDB "manual-ask").
// Nothing here ever leaves the device: no network code at all.
//   files    { id, name, manual, revision, pages, bytes, addedAt, blob }
//   passages { id, fileId, manual, page, label, section, text }

const DB = 'manual-ask', VER = 1;
let dbp = null;
function db() {
  if (dbp) return dbp;
  dbp = new Promise((res, rej) => {
    const r = indexedDB.open(DB, VER);
    r.onupgradeneeded = () => {
      const d = r.result;
      if (!d.objectStoreNames.contains('files')) d.createObjectStore('files', { keyPath: 'id' });
      if (!d.objectStoreNames.contains('passages')) d.createObjectStore('passages', { keyPath: 'id' }).createIndex('byFile', 'fileId');
    };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  return dbp;
}
const done = (tx) => new Promise((res, rej) => { tx.oncomplete = res; tx.onerror = () => rej(tx.error); tx.onabort = () => rej(tx.error); });
const req = (r) => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });

export async function files() {
  const d = await db();
  const all = await req(d.transaction('files').objectStore('files').getAll());
  return all.map(({ blob, ...meta }) => meta).sort((a, b) => a.manual.localeCompare(b.manual) || a.name.localeCompare(b.name));
}
export async function fileBlob(id) {
  const d = await db();
  return (await req(d.transaction('files').objectStore('files').get(id)))?.blob || null;
}
export async function addFile(rec, passages) {
  const d = await db();
  const tx = d.transaction(['files', 'passages'], 'readwrite');
  tx.objectStore('files').put(rec);
  const ps = tx.objectStore('passages');
  for (const p of passages) ps.put(p);
  await done(tx);
}
export async function removeFile(id) {
  const d = await db();
  const tx = d.transaction(['files', 'passages'], 'readwrite');
  tx.objectStore('files').delete(id);
  const idx = tx.objectStore('passages').index('byFile');
  const keys = await req(idx.getAllKeys(IDBKeyRange.only(id)));
  for (const k of keys) tx.objectStore('passages').delete(k);
  await done(tx);
}
export async function allPassages() {
  const d = await db();
  return req(d.transaction('passages').objectStore('passages').getAll());
}
// Ask iOS to keep this storage (not cleared under pressure).
export async function persist() { try { return await navigator.storage?.persist?.(); } catch { return false; } }
export async function usage() { try { return await navigator.storage?.estimate?.(); } catch { return null; } }
