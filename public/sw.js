/* 우리살집 서비스워커.
   - 앱 셸(index·manifest·아이콘)만 미리 캐시한다.
   - 페이지 이동: 네트워크 우선, 오프라인이면 캐시된 셸.
   - 정적 자산(해시 파일명): 캐시 우선 + 백그라운드 갱신.
   - 없는 파일을 달라고 하면 서버가 앱 첫 화면(HTML)을 200으로 준다. 새 버전을
     올린 직후 이것을 JS·CSS로 저장하면 앱이 계속 안 열리므로 저장도, 꺼내
     쓰지도 않는다.
   - /api/ 는 절대 캐시하지 않는다(계정·개인 데이터).
   - 업데이트: 새 워커는 대기하다가 사용자가 배너에서 새로고침을 누를 때 교체된다.
     배포할 때 CACHE 버전을 올리면 옛 캐시가 정리된다. */
const CACHE = "home-guide-v4";
const SHELL = [
  "/",
  "/index.html",
  "/manifest.webmanifest",
  "/icons/favicon.svg",
  "/icons/icon-192.png",
];

const isHtml = (res) =>
  (res.headers.get("content-type") || "").includes("text/html");

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) => cache.addAll(SHELL)),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("message", (event) => {
  if (event.data === "SKIP_WAITING") self.skipWaiting();
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return; // 지도 타일 등 외부 요청은 그대로
  if (url.pathname.startsWith("/api/")) return;

  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request)
        .then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(CACHE).then((cache) => cache.put("/index.html", copy));
          }
          return res;
        })
        .catch(() => caches.match("/index.html")),
    );
    return;
  }

  event.respondWith(
    caches.match(request).then((hit) => {
      const cached = hit && !isHtml(hit) ? hit : undefined;
      const network = fetch(request)
        .then((res) => {
          if (res.ok && !isHtml(res)) {
            const copy = res.clone();
            caches.open(CACHE).then((cache) => cache.put(request, copy));
          }
          return res;
        })
        .catch(() => cached || Response.error());
      return cached || network;
    }),
  );
});
