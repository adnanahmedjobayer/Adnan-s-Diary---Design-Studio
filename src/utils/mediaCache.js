const TOAST_EVENT = 'adnans-toast';
const dataToBlobMap = new Map();
const blobToDataMap = new Map();
const trackedBlobUrls = new Set();

export function trackBlobUrl(url) {
  if (typeof url === 'string' && url.startsWith('blob:')) {
    trackedBlobUrls.add(url);
  }
  return url;
}

export function dataUrlToBlobUrl(src) {
  if (!src || typeof src !== 'string') return src;
  if (src.startsWith('blob:')) {
    trackedBlobUrls.add(src);
    return src;
  }
  if (!src.startsWith('data:')) return src;
  if (dataToBlobMap.has(src)) return dataToBlobMap.get(src);

  try {
    const commaIdx = src.indexOf(',');
    if (commaIdx === -1) return src;
    const meta = src.slice(5, commaIdx);
    const raw = src.slice(commaIdx + 1);
    const mime = meta.split(';')[0] || 'image/png';
    const isB64 = meta.includes(';base64');
    let u8;
    if (isB64) {
      const bin = atob(raw);
      u8 = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
    } else {
      u8 = new TextEncoder().encode(decodeURIComponent(raw));
    }
    const blobUrl = URL.createObjectURL(new Blob([u8], { type: mime }));
    if (dataToBlobMap.size >= 50) {
      const oldestKey = dataToBlobMap.keys().next().value;
      dataToBlobMap.delete(oldestKey);
    }
    if (blobToDataMap.size >= 50) {
      const oldestBlob = blobToDataMap.keys().next().value;
      blobToDataMap.delete(oldestBlob);
    }
    dataToBlobMap.set(src, blobUrl);
    blobToDataMap.set(blobUrl, src);
    trackedBlobUrls.add(blobUrl);
    return blobUrl;
  } catch {
    return src;
  }
}

export async function blobUrlToDataUrl(src) {
  if (!src || typeof src !== 'string' || !src.startsWith('blob:')) return src;
  if (blobToDataMap.has(src)) return blobToDataMap.get(src);
  try {
    const res = await fetch(src);
    const blob = await res.blob();
    const dataUrl = await new Promise((resolve) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(reader.result || src);
      reader.readAsDataURL(blob);
    });
    if (typeof dataUrl === 'string' && dataUrl.startsWith('data:')) {
      if (blobToDataMap.size >= 50) {
        const oldestKey = blobToDataMap.keys().next().value;
        blobToDataMap.delete(oldestKey);
      }
      blobToDataMap.set(src, dataUrl);
    }
    return dataUrl;
  } catch {
    return src;
  }
}

export function revokeUnusedBlobUrls(activeUrls) {
  if (!activeUrls || typeof URL?.revokeObjectURL !== 'function') return;
  for (const url of Array.from(trackedBlobUrls)) {
    if (activeUrls.has(url)) continue;
    const dataKey = blobToDataMap.get(url);
    if (dataKey && dataToBlobMap.get(dataKey) === url) {
      dataToBlobMap.delete(dataKey);
    }
    blobToDataMap.delete(url);
    trackedBlobUrls.delete(url);
    try {
      URL.revokeObjectURL(url);
    } catch {}
  }
}

export function showToast(message, tone = 'info') {
  if (typeof window === 'undefined' || !message) return;
  window.dispatchEvent(
    new CustomEvent(TOAST_EVENT, {
      detail: { id: Date.now() + Math.random(), message: String(message), tone }
    })
  );
}

export function subscribeToast(cb) {
  const handler = (e) => cb(e.detail);
  window.addEventListener(TOAST_EVENT, handler);
  return () => window.removeEventListener(TOAST_EVENT, handler);
}
