import { extractAdpPreview, parseAdpFile } from '../../utils/adpHandler';

const PREVIEW_DB = 'adnans_theme_previews_v1';
const PREVIEW_STORE = 'previews';

const themeFiles = import.meta.glob('./**/*.{adp,png,jpg,jpeg,webp}', {
  eager: true,
  query: '?url',
  import: 'default'
});

function openPreviewDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(PREVIEW_DB, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(PREVIEW_STORE)) {
        db.createObjectStore(PREVIEW_STORE, { keyPath: 'key' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function loadAllCachedPreviews() {
  try {
    const db = await openPreviewDB();
    return await new Promise((resolve) => {
      const tx = db.transaction(PREVIEW_STORE, 'readonly');
      const req = tx.objectStore(PREVIEW_STORE).getAll();
      req.onsuccess = () => {
        const map = new Map();
        for (const item of req.result || []) {
          map.set(item.key, item);
        }
        resolve(map);
      };
      req.onerror = () => resolve(new Map());
    });
  } catch {
    return new Map();
  }
}

async function saveCachedPreview(key, title, thumbnail) {
  try {
    const db = await openPreviewDB();
    await new Promise((resolve) => {
      const tx = db.transaction(PREVIEW_STORE, 'readwrite');
      tx.objectStore(PREVIEW_STORE).put({ key, title, thumbnail, updatedAt: Date.now() });
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {}
}

async function compressPreviewUrl(blobUrl) {
  if (!blobUrl) return null;
  try {
    const img = new Image();
    img.src = blobUrl;
    await img.decode();
    const size = 160;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    const r = (img.naturalWidth || 1) / (img.naturalHeight || 1);
    let dw = size, dh = size, dx = 0, dy = 0;
    if (r > 1) {
      dw = size * r;
      dx = (size - dw) / 2;
    } else {
      dh = size / r;
      dy = (size - dh) / 2;
    }
    ctx.drawImage(img, dx, dy, dw, dh);
    return canvas.toDataURL('image/webp', 0.8);
  } catch {
    return null;
  } finally {
    if (blobUrl.startsWith('blob:')) {
      URL.revokeObjectURL(blobUrl);
    }
  }
}

export function getDefaultThemeList() {
  const map = {};

  for (const [path, url] of Object.entries(themeFiles)) {
    const parts = path.split('/');

    if (parts.length === 2) {
      const fileName = parts[1];
      if (fileName.toLowerCase().endsWith('.adp')) {
        const id = fileName.replace(/\.adp$/i, '');
        map[`file:${id}`] = {
          id,
          title: id.replace(/[-_]/g, ' '),
          adpUrl: url,
          thumbnail: null
        };
      }
      continue;
    }

    if (parts.length === 3) {
      const folder = parts[1];
      const fileName = parts[2].toLowerCase();
      const key = `dir:${folder}`;

      if (!map[key]) {
        map[key] = {
          id: folder,
          title: folder.replace(/[-_]/g, ' '),
          thumbnail: null
        };
      }

      if (/\.(png|jpe?g|webp)$/.test(fileName)) {
        map[key].thumbnail = url;
      } else if (fileName.endsWith('.adp')) {
        map[key].adpUrl = url;
      }
    }
  }

  return Object.values(map).filter((item) => item.adpUrl);
}

export async function loadDefaultThemePreviews(list, onItemLoaded = null) {
  const cacheMap = await loadAllCachedPreviews();
  const out = [...list];
  const pending = [];

  for (let i = 0; i < out.length; i++) {
    const item = out[i];
    if (item.thumbnail) continue;
    const cacheKey = `${item.id}:${item.adpUrl}`;
    const cached = cacheMap.get(cacheKey);
    if (cached && cached.thumbnail) {
      out[i] = {
        ...item,
        title: cached.title || item.title,
        thumbnail: cached.thumbnail
      };
      onItemLoaded?.(out[i], i);
    } else {
      pending.push({ index: i, item, cacheKey });
    }
  }

  for (const job of pending) {
    try {
      const res = await fetch(job.item.adpUrl);
      if (res.ok) {
        const blob = await res.blob();
        const preview = await extractAdpPreview(blob);
        const compressedThumb = preview.thumbnail
          ? await compressPreviewUrl(preview.thumbnail)
          : null;
        const nextItem = {
          ...job.item,
          title: preview.title || job.item.title,
          thumbnail: compressedThumb || job.item.thumbnail
        };
        out[job.index] = nextItem;
        if (nextItem.thumbnail) {
          await saveCachedPreview(job.cacheKey, nextItem.title, nextItem.thumbnail);
        }
        onItemLoaded?.(nextItem, job.index);
      }
    } catch {}
    await new Promise((r) => setTimeout(r, 24));
  }

  return out;
}

export async function loadDefaultAdpTheme(adpUrl) {
  const res = await fetch(adpUrl);
  if (!res.ok) throw new Error('Theme file not found');
  const blob = await res.blob();
  return await parseAdpFile(blob);
}
