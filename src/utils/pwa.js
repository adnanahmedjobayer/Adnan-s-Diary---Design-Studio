const OFFLINE_EVENT = 'adnans-offline-progress';
const INSTALL_EVENT = 'adnans-install-ready';
const UPDATE_EVENT = 'adnans-app-update';
const DISMISS_KEY = 'adnans_pwa_install_dismissed_v1';
const VER_KEY = 'adnans_app_build_ver_v1';
const SHARED_INBOX = 'adnans-shared-inbox';

let deferredPrompt = null;
let lastOfflineState = { active: false, done: false, percent: 0, label: '', doneCount: 0, total: 0 };
let updateState = { available: false, version: null };

function emitOffline(state) {
  lastOfflineState = { ...lastOfflineState, ...state };
  window.dispatchEvent(new CustomEvent(OFFLINE_EVENT, { detail: lastOfflineState }));
}

function emitInstallReady() {
  window.dispatchEvent(new CustomEvent(INSTALL_EVENT));
}

function emitAppUpdate(state) {
  updateState = { ...updateState, ...state };
  window.dispatchEvent(new CustomEvent(UPDATE_EVENT, { detail: updateState }));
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
  try { localStorage.setItem(DISMISS_KEY, '1'); } catch {}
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

export function getNotifPermission() {
  if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported';
  return Notification.permission;
}

export async function requestBrowserNotifPermission() {
  if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported';
  try { return await Notification.requestPermission(); } catch { return 'denied'; }
}

export function sendLocalBrowserNotif(title, body) {
  if (typeof window === 'undefined' || !('Notification' in window)) return;
  if (Notification.permission !== 'granted') return;
  try {
    new Notification(title || "Adnan's Diary", { body: body || '', icon: '/icon-192.png', badge: '/icon-192.png' });
  } catch {}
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

export function subscribeAppUpdate(cb) {
  cb(updateState);
  const handler = (e) => cb(e.detail);
  window.addEventListener(UPDATE_EVENT, handler);
  return () => window.removeEventListener(UPDATE_EVENT, handler);
}

export async function checkLiveVersionUpdate() {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return false;
  try {
    const res = await fetch(`/version.json?t=${Date.now()}`, { cache: 'no-store' });
    if (!res.ok) return false;
    const data = await res.json();
    if (!data?.version) return false;
    const saved = localStorage.getItem(VER_KEY);
    if (!saved) { localStorage.setItem(VER_KEY, data.version); return false; }
    if (saved !== data.version) { emitAppUpdate({ available: true, version: data.version }); return true; }
  } catch {}
  return false;
}

export async function triggerManualOfflineSync() {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return { ok: false, reason: 'offline' };
  }
  if (!('serviceWorker' in navigator)) {
    return { ok: false, reason: 'unsupported' };
  }
  try {
    const reg = await navigator.serviceWorker.ready;
    await reg.update().catch(() => {});
    const target = navigator.serviceWorker.controller || reg.active;
    if (!target) return { ok: false, reason: 'nosw' };
    target.postMessage({ type: 'PURGE_ALL_CACHES' });
    return { ok: true };
  } catch {
    return { ok: false, reason: 'error' };
  }
}

export async function consumeSharedInboxMedia() {
  if (typeof caches === 'undefined') return null;
  try {
    const inbox = await caches.open(SHARED_INBOX);
    const imgRes = await inbox.match('/__shared_image__');
    const txtRes = await inbox.match('/__shared_text__');
    let imageDataUrl = null;
    let sharedText = null;

    if (imgRes) {
      const blob = await imgRes.blob();
      imageDataUrl = await new Promise((resolve) => {
        const r = new FileReader();
        r.onloadend = () => resolve(typeof r.result === 'string' ? r.result : null);
        r.readAsDataURL(blob);
      });
      await inbox.delete('/__shared_image__');
    }
    if (txtRes) {
      sharedText = await txtRes.text();
      await inbox.delete('/__shared_text__');
    }
    if (!imageDataUrl && !sharedText) return null;
    return { imageDataUrl, sharedText };
  } catch {
    return null;
  }
}

export async function forceCleanCacheAndUpdate() {
  try {
    if ('caches' in window) {
      const keys = await caches.keys();
      await Promise.all(keys.filter((k) => k !== SHARED_INBOX).map((k) => caches.delete(k)));
    }
    if ('serviceWorker' in navigator) {
      const regs = await navigator.serviceWorker.getRegistrations();
      await Promise.all(regs.map((r) => r.update().catch(() => {})));
    }
    const res = await fetch(`/version.json?t=${Date.now()}`, { cache: 'no-store' }).catch(() => null);
    if (res && res.ok) {
      const data = await res.json().catch(() => null);
      if (data?.version) localStorage.setItem(VER_KEY, data.version);
    }
  } catch {}
  window.location.reload();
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
        emitOffline({
          active: true,
          done: false,
          percent: msg.percent ?? 0,
          label: msg.label || 'Caching...',
          doneCount: msg.done ?? 0,
          total: msg.total ?? 0
        });
      } else if (msg.type === 'OFFLINE_DOWNLOAD_DONE') {
        if (msg.version) localStorage.setItem(VER_KEY, msg.version);
        emitOffline({ active: false, done: true, percent: 100, label: 'All Offline Ready' });
      } else if (msg.type === 'SW_ACTIVATED' && msg.version) {
        const prev = localStorage.getItem(VER_KEY);
        if (prev && prev !== msg.version) {
          emitAppUpdate({ available: true, version: msg.version });
        } else if (!prev) {
          localStorage.setItem(VER_KEY, msg.version);
        }
        navigator.serviceWorker.controller?.postMessage({ type: 'START_OFFLINE_DOWNLOAD', force: true });
      }
    });

    window.addEventListener('load', () => {
      navigator.serviceWorker
        .register('/sw.js')
        .then((reg) => {
          reg.addEventListener('updatefound', () => {
            const nw = reg.installing;
            if (!nw) return;
            nw.addEventListener('statechange', () => {
              if (nw.state === 'installed' && navigator.serviceWorker.controller) {
                emitAppUpdate({ available: true, version: 'new' });
              }
            });
          });
          setTimeout(() => {
            const target = navigator.serviceWorker.controller || reg.active;
            target?.postMessage({ type: 'START_OFFLINE_DOWNLOAD' });
            checkLiveVersionUpdate();
          }, 2200);
        })
        .catch(() => {});
    });
  }
}
