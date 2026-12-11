import JSZip from 'jszip';
import { getLibraryBackgrounds } from '../library/backgrounds/loadBackgrounds';
import { getLibraryStickers } from '../library/stickers/loadStickers';
import { getLibraryFonts } from '../library/fonts/loadFonts';
import { getFontBinaryForAdp, registerSessionAdpFont } from './userLibrary';

function getExtFromMime(mime = '', fallback = 'png') {
  if (mime.includes('jpeg') || mime.includes('jpg')) return 'jpg';
  if (mime.includes('webp')) return 'webp';
  if (mime.includes('svg')) return 'svg';
  if (mime.includes('ttf')) return 'ttf';
  if (mime.includes('otf')) return 'otf';
  if (mime.includes('woff2')) return 'woff2';
  return fallback;
}

async function srcToBlob(src) {
  const res = await fetch(src);
  return await res.blob();
}

function toAppSourcePath(src) {
  if (!src || typeof src !== 'string') return src;
  if (typeof window !== 'undefined' && window.location?.origin) {
    const origin = window.location.origin;
    if (src.startsWith(origin + '/')) {
      return src.slice(origin.length);
    }
  }
  return src;
}

function buildSourceSet(list, keys) {
  const set = new Set();
  for (const item of list || []) {
    for (const k of keys) {
      const v = item?.[k];
      if (v && typeof v === 'string') {
        set.add(v);
        set.add(toAppSourcePath(v));
      }
    }
  }
  return set;
}

function isUserUploadedSrc(src, libSrcSet) {
  if (!src || typeof src !== 'string') return false;
  if (libSrcSet && (libSrcSet.has(src) || libSrcSet.has(toAppSourcePath(src)))) {
    return false;
  }
  return src.startsWith('blob:') || src.startsWith('data:');
}

export async function createAdpBlob({
  title = 'My Theme',
  bgConfig,
  layers,
  canvasSize = { width: 1080, height: 1080 },
  thumbnailBlob
}) {
  const zip = new JSZip();
  const cleanBg = { ...bgConfig };
  const cleanLayers = JSON.parse(JSON.stringify(layers));
  const usedFonts = new Set();
  const fontAssets = [];
  const appFontSources = [];

  const libBgSrcs = buildSourceSet(getLibraryBackgrounds(), ['imageSrc', 'src']);
  const libStickerSrcs = buildSourceSet(getLibraryStickers(), ['src']);
  const libFonts = getLibraryFonts() || [];

  if (cleanBg.useImage && cleanBg.imageSrc) {
    if (isUserUploadedSrc(cleanBg.imageSrc, libBgSrcs)) {
      try {
        const bgBlob = await srcToBlob(cleanBg.imageSrc);
        const ext = getExtFromMime(bgBlob.type, 'jpg');
        const assetPath = `assets/backgrounds/bg.${ext}`;
        zip.file(assetPath, bgBlob);
        cleanBg.imageAsset = assetPath;
        delete cleanBg.imageSrc;
      } catch (err) {
        console.warn('Background image pack skipped:', err);
      }
    } else {
      cleanBg.imageSrc = toAppSourcePath(cleanBg.imageSrc);
      delete cleanBg.imageAsset;
    }
  }

  for (const layer of cleanLayers) {
    if (layer.type === 'image' || layer.type === 'sticker') {
      const origSrc = layer.src;
      const origRaw = layer.rawSrc;

      if (origSrc) {
        if (isUserUploadedSrc(origSrc, libStickerSrcs)) {
          try {
            const stBlob = await srcToBlob(origSrc);
            const ext = getExtFromMime(stBlob.type, 'png');
            const assetPath = `assets/stickers/${layer.id}.${ext}`;
            zip.file(assetPath, stBlob);
            layer.srcAsset = assetPath;
            delete layer.src;
          } catch (err) {
            console.warn('Sticker pack skipped:', err);
          }
        } else {
          layer.src = toAppSourcePath(origSrc);
          delete layer.srcAsset;
        }
      }

      if (origRaw) {
        if (origRaw === origSrc) {
          delete layer.rawSrc;
        } else if (isUserUploadedSrc(origRaw, libStickerSrcs)) {
          try {
            const rawBlob = await srcToBlob(origRaw);
            const ext = getExtFromMime(rawBlob.type, 'png');
            const rawPath = `assets/stickers/${layer.id}_raw.${ext}`;
            zip.file(rawPath, rawBlob);
            layer.rawSrcAsset = rawPath;
            delete layer.rawSrc;
          } catch (err) {
            console.warn('Raw sticker pack skipped:', err);
          }
        } else {
          layer.rawSrc = toAppSourcePath(origRaw);
          delete layer.rawSrcAsset;
        }
      }
    }

    if (layer.type === 'shape' && layer.maskImageSrc) {
      if (isUserUploadedSrc(layer.maskImageSrc, libBgSrcs)) {
        try {
          const mBlob = await srcToBlob(layer.maskImageSrc);
          const ext = getExtFromMime(mBlob.type, 'png');
          const mPath = `assets/textures/${layer.id}_mask.${ext}`;
          zip.file(mPath, mBlob);
          layer.maskImageAsset = mPath;
          delete layer.maskImageSrc;
        } catch (err) {
          console.warn('Mask image pack skipped:', err);
        }
      } else {
        layer.maskImageSrc = toAppSourcePath(layer.maskImageSrc);
        delete layer.maskImageAsset;
      }
    }

    if (layer.type === 'text') {
      if (layer.textureSrc) {
        if (isUserUploadedSrc(layer.textureSrc)) {
          try {
            const texBlob = await srcToBlob(layer.textureSrc);
            const ext = getExtFromMime(texBlob.type, 'png');
            const assetPath = `assets/textures/${layer.id}.${ext}`;
            zip.file(assetPath, texBlob);
            layer.textureAsset = assetPath;
            delete layer.textureSrc;
          } catch (err) {
            console.warn('Texture pack skipped:', err);
          }
        } else {
          layer.textureSrc = toAppSourcePath(layer.textureSrc);
          delete layer.textureAsset;
        }
      }
      if (layer.font && layer.font !== 'sans-serif') {
        usedFonts.add(layer.font);
      }
    }
  }

  let fontIdx = 0;
  for (const fontName of usedFonts) {
    try {
      const fontData = await getFontBinaryForAdp(fontName, { onlyUser: true });
      if (fontData && fontData.buffer) {
        fontIdx += 1;
        const safeBase =
          fontName.replace(/[^a-zA-Z0-9_-]/g, '_').replace(/^_+|_+$/g, '') ||
          'font';
        const ext = fontData.ext || 'ttf';
        const assetPath = `assets/fonts/${safeBase}_${fontIdx}.${ext}`;
        zip.file(assetPath, fontData.buffer);
        fontAssets.push({ name: fontName, ext, asset: assetPath });
      } else {
        const libFont = libFonts.find((f) => f.name === fontName);
        if (libFont) {
          appFontSources.push({
            name: fontName,
            src: libFont.url ? toAppSourcePath(libFont.url) : null
          });
        }
      }
    } catch (err) {
      console.warn('Font pack skipped:', fontName, err);
    }
  }

  if (thumbnailBlob) {
    zip.file('thumbnail.png', thumbnailBlob);
  }

  const projectData = {
    format: 'adp',
    version: 2,
    title,
    canvas: {
      width: canvasSize?.width || 1080,
      height: canvasSize?.height || 1080
    },
    bg: cleanBg,
    layers: cleanLayers,
    fontAssets,
    ...(appFontSources.length > 0 ? { appFontSources } : {})
  };

  zip.file('project.json', JSON.stringify(projectData, null, 2));

  const buffer = await zip.generateAsync({
    type: 'arraybuffer',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 }
  });

  return new Blob([buffer], { type: 'application/octet-stream' });
}

export async function extractAdpPreview(fileOrBlob) {
  const zip = await JSZip.loadAsync(fileOrBlob);
  let title = null;
  let thumbnail = null;

  const projectFile = zip.file('project.json');
  if (projectFile) {
    try {
      const data = JSON.parse(await projectFile.async('string'));
      title = data.title || null;
    } catch {}
  }

  const thumbFile =
    zip.file('thumbnail.png') ||
    zip.file('thumbnail.jpg') ||
    zip.file('thumbnail.webp');

  if (thumbFile) {
    const blob = await thumbFile.async('blob');
    thumbnail = URL.createObjectURL(blob);
  }

  return { title, thumbnail };
}

export async function parseAdpFile(fileOrBlob) {
  const zip = await JSZip.loadAsync(fileOrBlob);
  const projectFile = zip.file('project.json');
  if (!projectFile) {
    throw new Error('Invalid .adp file (project.json not found)');
  }

  const projectData = JSON.parse(await projectFile.async('string'));
  const restoredBg = { ...(projectData.bg || {}) };

  if (restoredBg.imageAsset) {
    const bgZipFile = zip.file(restoredBg.imageAsset);
    if (bgZipFile) {
      const blob = await bgZipFile.async('blob');
      restoredBg.imageSrc = URL.createObjectURL(blob);
    }
    delete restoredBg.imageAsset;
  }

  const restoredLayers = await Promise.all(
    (projectData.layers || []).map(async (layer) => {
      const copy = { ...layer };
      if (copy.srcAsset) {
        const assetFile = zip.file(copy.srcAsset);
        if (assetFile) {
          const blob = await assetFile.async('blob');
          copy.src = URL.createObjectURL(blob);
        }
        delete copy.srcAsset;
      }
      if (copy.rawSrcAsset) {
        const rawFile = zip.file(copy.rawSrcAsset);
        if (rawFile) {
          const blob = await rawFile.async('blob');
          copy.rawSrc = URL.createObjectURL(blob);
        }
        delete copy.rawSrcAsset;
      }
      if (copy.textureAsset) {
        const texFile = zip.file(copy.textureAsset);
        if (texFile) {
          const blob = await texFile.async('blob');
          copy.textureSrc = URL.createObjectURL(blob);
        }
        delete copy.textureAsset;
      }
      if (copy.maskImageAsset) {
        const maskFile = zip.file(copy.maskImageAsset);
        if (maskFile) {
          const blob = await maskFile.async('blob');
          copy.maskImageSrc = URL.createObjectURL(blob);
        }
        delete copy.maskImageAsset;
      }
      return copy;
    })
  );

  const loadedPaths = new Set();
  if (Array.isArray(projectData.fontAssets)) {
    for (const meta of projectData.fontAssets) {
      try {
        const fFile = zip.file(meta.asset);
        if (!fFile) continue;
        loadedPaths.add(meta.asset);
        const buffer = await fFile.async('arraybuffer');
        await registerSessionAdpFont(meta.name, meta.ext || 'ttf', buffer);
      } catch (err) {
        console.warn('v2 font load failed:', meta.name, err);
      }
    }
  }

  const fontEntries = Object.keys(zip.files).filter(
    (name) =>
      name.startsWith('assets/fonts/') &&
      !zip.files[name].dir &&
      !loadedPaths.has(name)
  );
  for (const fontPath of fontEntries) {
    try {
      const fileName = fontPath.split('/').pop();
      const ext = (fileName.split('.').pop() || 'ttf').toLowerCase();
      const fontName = fileName
        .replace(/\.[^/.]+$/, '')
        .replace(/[_]+/g, ' ')
        .trim();
      const buffer = await zip.file(fontPath).async('arraybuffer');
      await registerSessionAdpFont(fontName, ext, buffer);
    } catch (err) {
      console.warn('Font load failed:', fontPath, err);
    }
  }

  return {
    title: projectData.title || 'Untitled Theme',
    canvasSize: projectData.canvas || { width: 1080, height: 1080 },
    bg: restoredBg,
    layers: restoredLayers
  };
}
