const CACHE_NAME = "church-workspace-shell-v5";

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(["/", "/manifest.webmanifest", "/icon.svg"]))
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k.startsWith("church-workspace-shell-") && k !== CACHE_NAME).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  // 보안 원칙: 인증/결재/문서 API 응답은 절대 Service Worker에 캐시하지 않는다.
  if (
    url.origin !== self.location.origin ||
    event.request.method !== "GET" ||
    url.pathname.startsWith("/api/") ||
    url.pathname.startsWith("/approvals/") ||
    url.pathname.startsWith("/accounts/") ||
    url.pathname.startsWith("/media/") ||
    url.pathname.startsWith("/admin/")
  ) {
    return;
  }

  event.respondWith(
    fetch(event.request)
      .then((response) => {
        if (url.origin === self.location.origin && url.pathname.startsWith("/assets/") &&
            response.headers.get("content-type")?.startsWith("text/html")) {
          return fetch(event.request, { cache: "reload" });
        }
        if (response.ok && url.origin === self.location.origin) {
          const clone = response.clone();
          void caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone));
        }
        return response;
      })
      .catch(() => caches.match(event.request))
  );
});
