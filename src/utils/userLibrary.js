import { getLibraryFonts } from '../library/fonts/loadFonts';

const DB_NAME = 'adnans_user_library_db';
const DB_VERSION = 1;
const STORES = ['fonts', 'backgrounds', 'stickers'];

const sessionFontMeta = new Map();
const sessionAdpBuffers = new Map();

function openLibDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      STORES.forEach((s) => {
        if (!db.objectStoreNames.contains(s)) {
          db.createObjectStore(s, { keyPath: 'id' });
        }
      });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function cleanName(fileName) {
  return fileName.replace(/\.[^/.]+$/, '').replace(/[-_]+/g, ' ').trim() || 'Untitled';
}

export async function getUserAssets(storeName) {
  try {
    const db = await openLibDB();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, 'readonly');
      const req = tx.objectStore(storeName).getAll();
      req.onsuccess = () => {
        const list = req.result || [];
        list.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
        resolve(list);
      };
      req.onerror = () => reject(req.error);
    });
  } catch {
    return [];
  }
}

async function getFontRecordById(id) {
  if (!id) return null;
  try {
    const db = await openLibDB();
    return await new Promise((resolve) => {
      const tx = db.transaction('fonts', 'readonly');
      const req = tx.objectStore('fonts').get(id);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}

export async function deleteUserAsset(storeName, id, fontName = null) {
  try {
    const db = await openLibDB();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, 'readwrite');
      tx.objectStore(storeName).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    if (storeName === 'fonts' && fontName) {
      sessionFontMeta.delete(fontName);
      sessionAdpBuffers.delete(fontName);
    }
  } catch {}
}

export async function saveUserImageAsset(storeName, file) {
  const dataUrl = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });

  const item = {
    id: `usr-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    name: cleanName(file.name),
    src: dataUrl,
    imageSrc: dataUrl,
    isUser: true,
    createdAt: Date.now()
  };

  const db = await openLibDB();
  await new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    tx.objectStore(storeName).put(item);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });

  return item;
}

export async function saveUserFont(file) {
  const buffer = await file.arrayBuffer();
  const name = cleanName(file.name);
  const ext = (file.name.split('.').pop() || 'ttf').toLowerCase();

  const face = new FontFace(name, buffer.slice(0));
  await face.load();
  document.fonts.add(face);

  const item = {
    id: `uf-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    name,
    ext,
    buffer,
    isUser: true,
    createdAt: Date.now()
  };

  const db = await openLibDB();
  await new Promise((resolve, reject) => {
    const tx = db.transaction('fonts', 'readwrite');
    tx.objectStore('fonts').put(item);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });

  sessionFontMeta.set(name, { id: item.id, name, ext });
  return { id: item.id, name, ext, isUser: true, createdAt: item.createdAt };
}

export async function registerAllUserFonts() {
  const list = await getUserAssets('fonts');
  for (const f of list) {
    try {
      if (!f.buffer) continue;
      const face = new FontFace(f.name, f.buffer);
      await face.load();
      document.fonts.add(face);
      sessionFontMeta.set(f.name, { id: f.id, name: f.name, ext: f.ext || 'ttf' });
    } catch {}
  }
}

export async function registerSessionAdpFont(name, ext, buffer) {
  const face = new FontFace(name, buffer.slice(0));
  await face.load();
  document.fonts.add(face);
  sessionAdpBuffers.set(name, { name, ext, buffer: buffer.slice(0) });
}

export async function getFontBinaryForAdp(fontName, { onlyUser = false } = {}) {
  if (!fontName || fontName === 'sans-serif') return null;

  if (sessionAdpBuffers.has(fontName)) {
    const meta = sessionAdpBuffers.get(fontName);
    return {
      name: fontName,
      ext: meta.ext || 'ttf',
      buffer: meta.buffer
    };
  }

  if (sessionFontMeta.has(fontName)) {
    const meta = sessionFontMeta.get(fontName);
    const rec = await getFontRecordById(meta.id);
    if (rec?.buffer) {
      return { name: fontName, ext: rec.ext || 'ttf', buffer: rec.buffer };
    }
  }

  const userFonts = await getUserAssets('fonts');
  const matchedUser = userFonts.find((f) => f.name === fontName && f.buffer);
  if (matchedUser) {
    sessionFontMeta.set(fontName, {
      id: matchedUser.id,
      name: matchedUser.name,
      ext: matchedUser.ext || 'ttf'
    });
    return {
      name: fontName,
      ext: matchedUser.ext || 'ttf',
      buffer: matchedUser.buffer
    };
  }

  if (onlyUser) return null;

  const libFont = getLibraryFonts().find((f) => f.name === fontName);
  if (libFont && libFont.url) {
    try {
      const res = await fetch(libFont.url);
      const buffer = await res.arrayBuffer();
      const extMatch = libFont.url.match(/\.(ttf|otf|woff2|woff)(\?|$)/i);
      const ext = extMatch ? extMatch[1].toLowerCase() : 'ttf';
      return { name: fontName, ext, buffer };
    } catch {}
  }

  return null;
}
