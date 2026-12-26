// 기기 안 저장소(IndexedDB). news: 뉴스, vocab: 단어, rec: 녹음
let opening;
const open = () => (opening ??= new Promise((ok, no) => {
  const r = indexedDB.open("news-shadowing", 1);
  r.onupgradeneeded = () => { for (const s of ["news", "vocab", "rec"]) r.result.createObjectStore(s, { keyPath: "id" }); };
  r.onsuccess = () => ok(r.result);
  r.onerror = () => no(r.error);
}));
async function run(store, mode, fn) {
  const db = await open();
  return new Promise((ok, no) => {
    const tx = db.transaction(store, mode), q = fn(tx.objectStore(store));
    tx.oncomplete = () => ok(q?.result);
    tx.onerror = tx.onabort = () => no(tx.error);
  });
}
export const all = (s) => run(s, "readonly", (o) => o.getAll());
export const get = (s, id) => run(s, "readonly", (o) => o.get(id));
export const put = (s, v) => run(s, "readwrite", (o) => o.put(v));
export const del = (s, id) => run(s, "readwrite", (o) => o.delete(id));
export const delPrefix = (s, p) => run(s, "readwrite", (o) => o.delete(IDBKeyRange.bound(p, p + "\uffff")));
