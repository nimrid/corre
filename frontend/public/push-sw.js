/* Zero-cache push-only Service Worker for Corre.
 * Intentionally has NO fetch/cache handlers so deployments and Privy auth never serve stale assets.
 */

self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener("push", (event) => {
  const defaults = {
    title: "Corre",
    body: "You have a new update on your account.",
    url: "/home",
    tag: "corre-alert",
    icon: "/corre_logo_192.png",
    badge: "/corre_logo_192.png",
  };
  let payload = { ...defaults };

  try {
    if (event.data) {
      const parsed = event.data.json();
      if (parsed && typeof parsed === "object") {
        payload = {
          ...defaults,
          ...parsed,
          title:
            typeof parsed.title === "string" && parsed.title.trim()
              ? parsed.title
              : defaults.title,
          body:
            typeof parsed.body === "string" && parsed.body.trim()
              ? parsed.body
              : defaults.body,
          url:
            typeof parsed.url === "string" && /^\/(?!\/|\\)/.test(parsed.url)
              ? parsed.url
              : defaults.url,
          tag:
            typeof parsed.tag === "string" && parsed.tag.trim()
              ? parsed.tag
              : defaults.tag,
          icon:
            typeof parsed.icon === "string" && parsed.icon.trim()
              ? parsed.icon
              : defaults.icon,
          badge:
            typeof parsed.badge === "string" && parsed.badge.trim()
              ? parsed.badge
              : defaults.badge,
        };
      }
    }
  } catch {
    const text = event.data ? event.data.text() : "";
    if (text && text.trim()) payload.body = text;
  }

  event.waitUntil(
    self.registration.showNotification(payload.title, {
      body: payload.body,
      icon: payload.icon,
      badge: payload.badge,
      tag: payload.tag,
      data: { url: payload.url },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const targetUrl = event.notification.data && event.notification.data.url;
  const safeUrl =
    typeof targetUrl === "string" && /^\/(?!\/|\\)/.test(targetUrl)
      ? targetUrl
      : "/home";

  event.waitUntil(
    self.clients
      .matchAll({ type: "window", includeUncontrolled: true })
      .then((windowClients) => {
        for (const client of windowClients) {
          if (client.url.startsWith(self.location.origin) && "focus" in client) {
            return client
              .focus()
              .then(() => ("navigate" in client ? client.navigate(safeUrl) : client));
          }
        }
        if (self.clients.openWindow) {
          return self.clients.openWindow(safeUrl);
        }
        return undefined;
      }),
  );
});

