const OFFLINE_EVENT = 'adnans-offline-progress';
const INSTALL_EVENT = 'adnans-install-ready';
const DISMISS_KEY = 'adnans_pwa_install_dismissed_v1';

let deferredPrompt = null;
let lastOfflineState = { active: false, done: false, percent: 0 };

function emitOffline(state) {
  lastOfflineState = { ...lastOfflineState, ...state };
  window.dispatchEvent(new CustomEvent(OFFLINE_EVENT, { detail: lastOfflineState }));
}

function emitInstallReady() {
  window.dispatchEvent(new CustomEvent(INSTALL_EVENT));
}

export function isStandalonePwa() {
  if (typeof window === 'undefined') return false;
  return (
    window.matchMedia?.('(display-mode: standalone)').matches ||
    window.navigator.standalone === true
  );
}

export function isIosBrowser() {
  if (typeof navigator === 'undefined') return false;
  return /iphone|ipad|ipod/i.test(navigator.userAgent || '') && !isStandalonePwa();
}

export function canShowNativeInstall() {
  return Boolean(deferredPrompt) && !isStandalonePwa();
}

export function shouldAutoShowInstallPopup() {
  if (isStandalonePwa()) return false;
  try {
    if (localStorage.getItem(DISMISS_KEY) === '1') return false;
  } catch {}
  return Boolean(deferredPrompt) || isIosBrowser();
}

export function markInstallPopupDismissed() {
  try {
    localStorage.setItem(DISMISS_KEY, '1');
  } catch {}
}

export async function triggerPwaInstall() {
  if (!deferredPrompt) return false;
  const promptEvt = deferredPrompt;
  deferredPrompt = null;
  emitInstallReady();
  try {
    await promptEvt.prompt();
    const choice = await promptEvt.userChoice;
    if (choice?.outcome === 'accepted') {
      markInstallPopupDismissed();
      return true;
    }
  } catch {}
  return false;
}

export function subscribeOfflineProgress(cb) {
  cb(lastOfflineState);
  const handler = (e) => cb(e.detail);
  window.addEventListener(OFFLINE_EVENT, handler);
  return () => window.removeEventListener(OFFLINE_EVENT, handler);
}

export function subscribeInstallReady(cb) {
  const handler = () => cb();
  window.addEventListener(INSTALL_EVENT, handler);
  return () => window.removeEventListener(INSTALL_EVENT, handler);
}

export function registerPWA() {
  if (typeof window === 'undefined') return;

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredPrompt = e;
    emitInstallReady();
  });

  window.addEventListener('appinstalled', () => {
    deferredPrompt = null;
    markInstallPopupDismissed();
    emitInstallReady();
  });

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.addEventListener('message', (event) => {
      const msg = event.data;
      if (!msg) return;
      if (msg.type === 'OFFLINE_DOWNLOAD_PROGRESS') {
        emitOffline({ active: true, done: false, percent: msg.percent ?? 0 });
      } else if (msg.type === 'OFFLINE_DOWNLOAD_DONE') {
        emitOffline({ active: false, done: true, percent: 100 });
      }
    });

    window.addEventListener('load', () => {
      navigator.serviceWorker
        .register('/sw.js')
        .then((reg) => {
          setTimeout(() => {
            const target = navigator.serviceWorker.controller || reg.active;
            if (target) {
              target.postMessage({ type: 'START_OFFLINE_DOWNLOAD' });
            }
          }, 1800);
        })
        .catch(() => {});
    });
  }
}
