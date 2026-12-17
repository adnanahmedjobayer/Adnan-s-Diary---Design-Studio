import { blobUrlToDataUrl } from './mediaCache';

const DB_NAME = 'adnans_drafts_db';
const STORE_NAME = 'drafts';
const DRAFTS_EVENT = 'adnans-drafts-updated';

function openDraftsDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function notifyDrafts() {
  window.dispatchEvent(new CustomEvent(DRAFTS_EVENT));
}

export function subscribeDrafts(cb) {
  window.addEventListener(DRAFTS_EVENT, cb);
  return () => window.removeEventListener(DRAFTS_EVENT, cb);
}

export async function getAllDrafts() {
  try {
    const db = await openDraftsDB();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).getAll();
      req.onsuccess = () => {
        const list = req.result || [];
        list.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
        resolve(list);
      };
      req.onerror = () => reject(req.error);
    });
  } catch {
    return [];
  }
}

export async function saveProjectDraft({
  id = null,
  title = 'Untitled Draft',
  thumbnail = null,
  bgConfig,
  layers,
  canvasSize = { width: 1080, height: 1080 }
}) {
  const cleanBg = { ...bgConfig };
  const origBgImg = cleanBg.imageSrc;
  if (cleanBg.imageSrc) {
    cleanBg.imageSrc = await blobUrlToDataUrl(cleanBg.imageSrc);
  }
  if (cleanBg.rawImageSrc) {
    cleanBg.rawImageSrc =
      cleanBg.rawImageSrc === origBgImg
        ? cleanBg.imageSrc
        : await blobUrlToDataUrl(cleanBg.rawImageSrc);
  }

  const cleanLayers = await Promise.all(
    (layers || []).map(async (l) => {
      const copy = l.customShape ? { ...l, customShape: { ...l.customShape } } : { ...l };
      const origSrc = copy.src;
      if (copy.src) {
        copy.src = await blobUrlToDataUrl(copy.src);
      }
      if (copy.rawSrc) {
        copy.rawSrc =
          copy.rawSrc === origSrc
            ? copy.src
            : await blobUrlToDataUrl(copy.rawSrc);
      }
      if (copy.textureSrc) {
        copy.textureSrc = await blobUrlToDataUrl(copy.textureSrc);
      }
      if (copy.maskImageSrc) {
        copy.maskImageSrc = await blobUrlToDataUrl(copy.maskImageSrc);
      }
      return copy;
    })
  );

  const item = {
    id: id || `drf-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    title: String(title || 'Untitled Draft').trim() || 'Untitled Draft',
    thumbnail,
    bgConfig: cleanBg,
    layers: cleanLayers,
    canvasSize: {
      width: canvasSize?.width || 1080,
      height: canvasSize?.height || 1080
    },
    updatedAt: Date.now()
  };

  const db = await openDraftsDB();
  await new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(item);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });

  notifyDrafts();
  return item;
}

export async function deleteProjectDraft(id) {
  try {
    const db = await openDraftsDB();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    notifyDrafts();
  } catch {}
}
