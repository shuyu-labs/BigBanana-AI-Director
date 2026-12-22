export const registerPwaServiceWorker = (): void => {
  if (typeof window === 'undefined') return;
  if (!import.meta.env.PROD) return;
  if (!('serviceWorker' in navigator)) return;

  // The first page's scripts load before the worker takes control.
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    const assets = performance.getEntriesByType('resource')
      .map(entry => new URL(entry.name))
      .filter(url => url.origin === location.origin && /^\/assets\/[^/]+\.(js|css)$/.test(url.pathname))
      .map(url => url.pathname);
    navigator.serviceWorker.controller?.postMessage({ type: 'cache-entry', assets });
  });

  window.addEventListener(
    'load',
    () => {
      navigator.serviceWorker
        .register('/sw.js')
        .then((registration) => {
          registration.update().catch(error => console.warn('PWA update check failed.', error));
        })
        .catch((error) => {
          console.warn('PWA service worker registration failed.', error);
        });
    },
    { once: true }
  );
};