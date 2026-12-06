import JSZip from 'jszip';
import { getUserAssets, registerAllUserFonts } from './userLibrary';
import { DEFAULT_WATERMARK, loadWatermarkConfig, saveWatermarkConfig } from './watermark';

const LIB_DB_NAME = 'adnans_user_library_db';
const LIB_DB_VERSION = 1;
const LIB_STORES = ['fonts', 'backgrounds', 'stickers'];

const LOCAL_KEYS = [
  'adnans_global_solids_v1',
  'adnans_global_gradients_v1',
  'adnans_user_custom_shapes_v1',
  'adnans_user_text_styles_v1',
  'adnans_user_shape_styles_v1',
  'adnans_autosave_pref'
];

function openLibDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(LIB_DB_NAME, LIB_DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      LIB_STORES.forEach((s) => {
        if (!db.objectStoreNames.contains(s)) {
          db.createObjectStore(s, { keyPath: 'id' });
        }
      });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function replaceStoreItems(storeName, items) {
  const db = await openLibDB();
  await new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    const store = tx.objectStore(storeName);
    store.clear();
    for (const item of items) {
      store.put(item);
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function createFullBackupZip() {
  const zip = new JSZip();

  const localDump = {};
  for (const key of LOCAL_KEYS) {
    try {
      const val = localStorage.getItem(key);
      if (val !== null) localDump[key] = val;
    } catch {}
  }
  zip.file('storage.json', JSON.stringify(localDump, null, 2));

  const watermark = await loadWatermarkConfig();
  zip.file('watermark.json', JSON.stringify(watermark, null, 2));

  const fonts = await getUserAssets('fonts');
  const fontMeta = [];
  for (const f of fonts) {
    if (!f?.buffer) continue;
    const fileName = `${f.id}.${f.ext || 'ttf'}`;
    zip.file(`fonts/${fileName}`, f.buffer);
    fontMeta.push({
      id: f.id,
      name: f.name,
      ext: f.ext || 'ttf',
      isUser: true,
      createdAt: f.createdAt || Date.now(),
      file: `fonts/${fileName}`
    });
  }
  zip.file('fonts.json', JSON.stringify(fontMeta, null, 2));

  const backgrounds = await getUserAssets('backgrounds');
  zip.file('backgrounds.json', JSON.stringify(backgrounds));

  const stickers = await getUserAssets('stickers');
  zip.file('stickers.json', JSON.stringify(stickers));

  zip.file(
    'backup.json',
    JSON.stringify({
      format: 'adnans-backup',
      version: 1,
      createdAt: Date.now()
    })
  );

  const buf = await zip.generateAsync({
    type: 'arraybuffer',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 }
  });

  return new Blob([buf], { type: 'application/zip' });
}

export async function restoreFullBackupZip(fileOrBlob) {
  const zip = await JSZip.loadAsync(fileOrBlob);
  const metaFile = zip.file('backup.json');
  if (!metaFile) {
    throw new Error('Invalid backup archive');
  }
  const meta = JSON.parse(await metaFile.async('string'));
  if (meta?.format !== 'adnans-backup') {
    throw new Error('Unsupported backup format');
  }

  const storageFile = zip.file('storage.json');
  if (storageFile) {
    const localDump = JSON.parse(await storageFile.async('string'));
    for (const key of LOCAL_KEYS) {
      if (typeof localDump[key] === 'string') {
        localStorage.setItem(key, localDump[key]);
      }
    }
  }

  let restoredWatermark = { ...DEFAULT_WATERMARK };
  const wmFile = zip.file('watermark.json');
  if (wmFile) {
    const parsedWm = JSON.parse(await wmFile.async('string'));
    restoredWatermark = await saveWatermarkConfig(parsedWm);
  }

  const fontsMetaFile = zip.file('fonts.json');
  if (fontsMetaFile) {
    const fontMeta = JSON.parse(await fontsMetaFile.async('string'));
    const fontItems = [];
    for (const item of fontMeta) {
      const binFile = zip.file(item.file);
      if (!binFile) continue;
      const buffer = await binFile.async('arraybuffer');
      fontItems.push({
        id: item.id,
        name: item.name,
        ext: item.ext || 'ttf',
        buffer,
        isUser: true,
        createdAt: item.createdAt || Date.now()
      });
    }
    await replaceStoreItems('fonts', fontItems);
    await registerAllUserFonts();
  }

  const bgFile = zip.file('backgrounds.json');
  if (bgFile) {
    const backgrounds = JSON.parse(await bgFile.async('string'));
    await replaceStoreItems('backgrounds', Array.isArray(backgrounds) ? backgrounds : []);
  }

  const stFile = zip.file('stickers.json');
  if (stFile) {
    const stickers = JSON.parse(await stFile.async('string'));
    await replaceStoreItems('stickers', Array.isArray(stickers) ? stickers : []);
  }

  window.dispatchEvent(new CustomEvent('adnans-palette-updated'));

  let customShapes = [];
  try {
    const rawShapes = localStorage.getItem('adnans_user_custom_shapes_v1');
    customShapes = rawShapes ? JSON.parse(rawShapes) : [];
  } catch {}

  return {
    watermark: restoredWatermark,
    customShapes: Array.isArray(customShapes) ? customShapes : []
  };
}
