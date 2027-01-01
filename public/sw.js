// Replace the legacy push worker without affecting PWA installation.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    const subscription = await self.registration.pushManager?.getSubscription();
    await subscription?.unsubscribe();
    for (const notification of await self.registration.getNotifications()) notification.close();
    await self.clients.claim();
  })());
});
