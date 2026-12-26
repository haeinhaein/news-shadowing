// 사전(28MB)은 한 번 받으면 다시 받지 않는다. 앱 파일은 항상 새것을 먼저 찾고, 인터넷이 없을 때만 저장된 것을 쓴다.
const APP = "app-v1", DICT = "dict-jpreprocess-0.15.0";
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k !== APP && k !== DICT) await caches.delete(k);
  await self.clients.claim();
})()));
self.addEventListener("fetch", (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== "GET" || u.origin !== location.origin) return;
  const dict = u.pathname.includes("/vendor/");
  e.respondWith((async () => {
    const c = await caches.open(dict ? DICT : APP), hit = await c.match(e.request);
    if (dict && hit) return hit;
    try {
      const r = await fetch(e.request, dict ? {} : { cache: "no-cache" });
      if (r.ok) e.waitUntil(c.put(e.request, r.clone()).catch(() => {}));
      return r;
    } catch (err) { if (hit) return hit; throw err; }
  })());
});
