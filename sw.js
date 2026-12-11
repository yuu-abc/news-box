const CACHE_NAME = "news-box-v8";
const ROOT = new URL(self.registration.scope);
const SHELL = ["./", "./index.html", "./styles.css", "./model.js", "./news-box.js", "./manifest.webmanifest", "./news-box-icon.png"]
  .map((path) => new URL(path, ROOT).href);
const shellPaths = new Set(SHELL);
const indexUrl = new URL("./index.html", ROOT).href;

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE_NAME)
    .then((cache) => cache.addAll(SHELL.map((url) => new Request(url, { cache: "reload" }))))
    .then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((key) => key.startsWith("news-box-") && key !== CACHE_NAME).map((key) => caches.delete(key))))
    .then(() => self.clients.claim()));
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== ROOT.origin) return;
  url.search = "";
  url.hash = "";
  if (!shellPaths.has(url.href)) return;

  if (request.mode === "navigate") {
    event.respondWith(fetch(request).catch(async () => (await caches.open(CACHE_NAME)).match(indexUrl)));
    return;
  }
  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    return await cache.match(url.href) || fetch(request);
  })());
});
