/* ORION Telemetry PWA Service Worker (Web Push Only, Zero API Caching) */

self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "SKIP_WAITING") {
    self.skipWaiting();
  }
});

self.addEventListener("fetch", (event) => {
  const url = event.request.url || "";
  if (url.includes("/api/") || url.includes("/dipo_api/")) {
    return;
  }
});

self.addEventListener("push", (event) => {
  let payload = {
    title: "ORION Notifikasi Armada",
    body: "Pembaruan telemetri penting diterima.",
    url: "/gcui/dashboard",
    tag: `orion-alert-${Date.now()}`,
    requireInteraction: false,
  };

  if (event.data) {
    try {
      const parsed = event.data.json();
      if (parsed && typeof parsed === "object") {
        const eventType =
          typeof parsed.event_type === "string" && parsed.event_type ? parsed.event_type : "";
        const unitId = typeof parsed.unit_id === "string" && parsed.unit_id ? parsed.unit_id : "";
        const isCritical =
          parsed.severity === "critical" ||
          eventType === "CRITICAL_BATTERY" ||
          eventType === "DTC_ALERT";

        payload = {
          title: typeof parsed.title === "string" && parsed.title ? parsed.title : payload.title,
          body: typeof parsed.body === "string" && parsed.body ? parsed.body : payload.body,
          url: typeof parsed.url === "string" && parsed.url ? parsed.url : payload.url,
          tag:
            typeof parsed.tag === "string" && parsed.tag
              ? parsed.tag
              : eventType
                ? `orion-${eventType}-${unitId || "unit"}-${Date.now()}`
                : `orion-alert-${Date.now()}`,
          requireInteraction: isCritical,
        };
      }
    } catch {
      const text = event.data.text();
      if (text) {
        payload.body = text;
      }
    }
  }

  event.waitUntil(
    self.registration.showNotification(payload.title, {
      body: payload.body,
      icon: "/icons/icon-192.png",
      badge: "/icons/icon-192.png",
      tag: payload.tag,
      renotify: true,
      requireInteraction: payload.requireInteraction,
      data: { url: payload.url },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const targetUrl = (event.notification.data && event.notification.data.url) || "/gcui/dashboard";

  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clientList) => {
      const origin = self.location ? self.location.origin : "";
      const sameOriginClient = clientList.find(
        (c) => "focus" in c && (!origin || (c.url && c.url.startsWith(origin))),
      );

      if (sameOriginClient && "focus" in sameOriginClient) {
        return sameOriginClient.focus().then((focused) => {
          if (focused && "navigate" in focused && typeof focused.navigate === "function") {
            return focused.navigate(targetUrl).catch(() => focused);
          }
          return focused;
        });
      }

      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
      return undefined;
    }),
  );
});
