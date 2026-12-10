export const SERVICE_WORKER_JS = `
self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener("push", (event) => {
  let data = { title: "Ding", body: "Action requested", url: "/inbox", tag: "ding" };
  try {
    if (event.data) data = Object.assign(data, event.data.json());
  } catch {}
  event.waitUntil(
    self.registration.showNotification(data.title || "Ding", {
      body: data.body || "Tap to respond",
      icon: "/apple-touch-icon.png",
      badge: "/apple-touch-icon.png",
      tag: data.tag || data.id || "ding",
      renotify: true,
      requireInteraction: data.mode === "gate",
      data: { url: data.url || "/inbox" },
    })
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const targetUrl = (event.notification.data && event.notification.data.url) || "/inbox";
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clients) => {
      for (const client of clients) {
        if ("navigate" in client && "focus" in client) {
          return client
            .navigate(targetUrl)
            .then(() => client.focus())
            .catch(() => (self.clients.openWindow ? self.clients.openWindow(targetUrl) : undefined));
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
    })
  );
});
`.trim();

export const ICON_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128">
  <rect width="128" height="128" rx="28" fill="#0b0f17"/>
  <path d="M64 26c-17 0-28 11-28 28v16l-8 12v4h72v-4l-8-12V54c0-17-11-28-28-28z" fill="#22c55e"/>
  <circle cx="64" cy="96" r="10" fill="#22c55e"/>
</svg>`;

// 180x180 PNG icon for iOS Home Screen (`apple-touch-icon`, since iOS ignores SVG icons)
const APPLE_TOUCH_ICON_B64 =
  "iVBORw0KGgoAAAANSUhEUgAAALQAAAC0CAYAAAA9zQYyAAACWElEQVR42u3dsQmFQABEwcsNDM0tzG6tS0swEOTcneA1sAzC1/M7lnW7pJSGEQS0BLQEtAS0gJaAloCWgJaAFtAS0BLQEtAS0AJaAloCWgJaAlpAS0BLQEtAS0ALaAloCWgJaAloAS0BLQEtAS0BLaAloCWgJaAFtCE+aD8POwD9L7BvsyPQvwYMONAVkMEGOhIy2EBHQgYb6EjIYAMdixlqoKMggw10LGaogY7DDDXQcZihLgediLkd9YAZaqBhhhpomKEGGmiggYa5F/WAGWqggQYaaJihBhpooIGGuRc10EADDTPUQAMNNNAwQw000EADDTTQQAMNNMxQAw000EALaKCBBhpooIEGGmiggQYaaAENM9RAAw000EADDTTQQHeAhhNqoAU00EADDTTQQMMMNdACGmgBDTTQQMMMNdBAAw20gAYaaKBhhhpooIEGGmiggRbQMAtooIEGGmiggQYa6DzQ0EENtIAGGmiggQYaaJihBlpAAy2ggQYaaJihBhpooIEW0EALaJihBhpeyIEGBmigBTTQAhpoAQ000EALaKAFNNACGmiggS4t7ZvaHn2X4W38cDzQ5ZihBjr6JKAdgY77AWtPoOPuxtgVaKAF9Mz3yu0LdNyDHzsDDTTQRgAaaKCBBhpooIEuPwlob6BdoYEW0EADDTTQQAMNNNAC2lkOoOW0HdBAAw001DAD7Z1CAe2tb6DlfzmA1iNyOwAtAS2gJaAloCWgJaAFtAS0BLQEtAS0gJaAloCWgJaAFtAS0BLQEtAS0AJaAloCWgJaAlpAS/N3Ax5YnJ60tCxJAAAAAElFTkSuQmCC";

export function getAppleTouchIconBytes(): Uint8Array<ArrayBuffer> {
  const bin = atob(APPLE_TOUCH_ICON_B64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

export function buildManifestJson(rawStart: string | null): string {
  let startUrl = "/inbox";
  if (rawStart && /^\/(inbox|pair\/p_[a-z0-9]+_[a-z0-9]+)?$/.test(rawStart)) {
    startUrl = rawStart;
  }
  return JSON.stringify(
    {
      name: "Ding",
      short_name: "Ding",
      description: "Human-in-the-loop approval gates and alerts for AI agents & CI/CD",
      start_url: startUrl,
      scope: "/",
      display: "standalone",
      background_color: "#0b0f17",
      theme_color: "#0b0f17",
      icons: [
        {
          src: "/apple-touch-icon.png",
          sizes: "180x180",
          type: "image/png",
          purpose: "any maskable",
        },
        {
          src: "/icon.svg",
          sizes: "any",
          type: "image/svg+xml",
          purpose: "any",
        },
      ],
    },
    null,
    2,
  );
}
