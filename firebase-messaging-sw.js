// =========================================================
// firebase-messaging-sw.js - FCM 백그라운드 푸시 + PWA 오프라인 앱 셸 서비스 워커
// =========================================================

const APP_CACHE_NAME = "ryudiary-shell-v4-12";
const SHELL_ASSETS = [
  "./",
  "./index.html",
  "./style.css",
  "./manifest.json",
  "./app.js",
  "./auth.js",
  "./calendar.js",
  "./changelog.js",
  "./comments.js",
  "./daily-question.js",
  "./dday.js",
  "./draw.js",
  "./entries.js",
  "./entry-card.js",
  "./gestures.js",
  "./notice.js",
  "./notify.js",
  "./nudge.js",
  "./profile.js",
  "./question-ai.js",
  "./question-bank.js",
  "./questions.js",
  "./render.js",
  "./report.js",
  "./state.js",
  "./store.js",
  "./timelapse.js",
  "./ui.js",
  "./icons/favicon.svg",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
];

// 포커스 복귀 직후 초기화 중이던 클라이언트가 메시지를 놓치지 않도록 짧게 보관
let pendingFocusedClick = null;
const PENDING_CLICK_TTL_MS = 15000;

function getDefaultAppUrl() {
  return self.registration?.scope || `${self.location.origin}/`;
}

function extractNotificationMeta(notification) {
  const data = notification?.data || {};
  const fcmMsg = data.FCM_MSG || {};
  const tag =
    notification?.tag ||
    data.tag ||
    fcmMsg.data?.tag ||
    fcmMsg.notification?.tag ||
    "";

  const rawUrl =
    data.url ||
    fcmMsg.data?.url ||
    fcmMsg.fcmOptions?.link ||
    fcmMsg.notification?.click_action ||
    getDefaultAppUrl();

  let targetUrl = getDefaultAppUrl();
  try {
    const parsed = new URL(rawUrl, self.location.origin);
    if (parsed.origin === self.location.origin) {
      if (!parsed.searchParams.has("notif") && tag && tag !== "diary-update") {
        parsed.searchParams.set("notifTag", tag);
      }
      targetUrl = parsed.href;
    }
  } catch {
    // 잘못된 URL은 앱 기본 경로로 안전 폴백
  }

  return { url: targetUrl, tag };
}

// ★ Firebase Messaging SDK 내부 notificationclick 리스너보다 먼저 등록해
//   동일 출처 기존 PWA 창 재사용 + 딥링크 메시지 전달을 우선 처리합니다.
self.addEventListener("notificationclick", (event) => {
  event.stopImmediatePropagation();
  event.notification.close();

  const { url: urlToOpen, tag } = extractNotificationMeta(event.notification);
  const clickId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

  event.waitUntil(
    (async () => {
      const clientList = await clients.matchAll({
        type: "window",
        includeUncontrolled: true,
      });

      const sameOriginClients = clientList
        .filter((c) => typeof c.url === "string" && c.url.startsWith(self.location.origin))
        .sort((a, b) => {
          if (a.focused !== b.focused) return a.focused ? -1 : 1;
          if (a.visibilityState !== b.visibilityState) {
            return a.visibilityState === "visible" ? -1 : 1;
          }
          return 0;
        });

      for (const client of sameOriginClients) {
        try {
          if ("focus" in client) {
            await client.focus();
          }
          pendingFocusedClick = { url: urlToOpen, tag, clickId, ts: Date.now() };
          client.postMessage({
            type: "diary:notification-click",
            url: urlToOpen,
            tag,
            clickId,
          });
          return;
        } catch {
          // iOS PWA 등에서 해제된 창 포커스 실패 시 다음 창 또는 openWindow로 폴백
        }
      }

      pendingFocusedClick = null;
      if (clients.openWindow) {
        return clients.openWindow(urlToOpen);
      }
    })()
  );
});

self.addEventListener("message", (event) => {
  if (event.data?.type !== "diary:sw-check-pending") return;
  if (!pendingFocusedClick) return;

  const isFresh = Date.now() - pendingFocusedClick.ts <= PENDING_CLICK_TTL_MS;
  const payload = pendingFocusedClick;
  pendingFocusedClick = null;

  if (isFresh && event.source && typeof event.source.postMessage === "function") {
    event.source.postMessage({
      type: "diary:notification-click",
      url: payload.url,
      tag: payload.tag,
      clickId: payload.clickId,
    });
  }
});

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(APP_CACHE_NAME)
      .then((cache) => cache.addAll(SHELL_ASSETS).catch(() => {}))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k.startsWith("ryudiary-shell-") && k !== APP_CACHE_NAME)
            .map((k) => caches.delete(k))
        )
      )
      .then(() => self.clients.claim())
  );
});

// 동일 출처 앱 셸 파일은 Network-First(오프라인 시 캐시 폴백)로 응답하여 오프라인 진입 지원
self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  const isStaticAsset =
    req.mode === "navigate" ||
    /\.(html|css|js|json|svg|png|jpg|jpeg|webp|ico)$/i.test(url.pathname);
  if (!isStaticAsset) return;

  event.respondWith(
    fetch(req)
      .then((res) => {
        if (res && res.ok && res.type === "basic") {
          const clone = res.clone();
          caches.open(APP_CACHE_NAME).then((cache) => cache.put(req, clone)).catch(() => {});
        }
        return res;
      })
      .catch(async () => {
        const cached = await caches.match(req, { ignoreSearch: true });
        if (cached) return cached;
        if (req.mode === "navigate") {
          return caches.match("./index.html", { ignoreSearch: true });
        }
        return Response.error();
      })
  );
});

importScripts("https://www.gstatic.com/firebasejs/12.17.1/firebase-app-compat.js");
importScripts("https://www.gstatic.com/firebasejs/12.17.1/firebase-messaging-compat.js");

firebase.initializeApp({
  apiKey: "AIzaSyDJ_xp-Ahc4NbzPRPqdCd57E1Ai0Xjn7Ro",
  authDomain: "ryuwithagree.firebaseapp.com",
  projectId: "ryuwithagree",
  storageBucket: "ryuwithagree.firebasestorage.app",
  messagingSenderId: "843802806582",
  appId: "1:843802806582:web:fd8702bf1dd0d385d98b97",
});

const messaging = firebase.messaging();

messaging.onBackgroundMessage((payload) => {
  if (payload.notification) {
    return;
  }

  const title = payload.data?.title || "류이어리 💌";
  const body = payload.data?.body || payload.data?.message || "새로운 소식이 도착했습니다! ✨";

  const options = {
    body,
    icon: "icons/icon-192.png",
    badge: "icons/icon-192.png",
    data: {
      url: payload.data?.url || getDefaultAppUrl(),
      tag: payload.data?.tag || "diary-update",
    },
    tag: payload.data?.tag || "diary-update",
    renotify: true,
  };

  self.registration.showNotification(title, options);
});
