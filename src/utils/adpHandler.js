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

function stripViteHash(pathStr = '') {
  const file = String(pathStr).split('/').pop()?.split('?')[0] || '';
  return file.replace(/-[a-zA-Z0-9_-]{6,}(\.[^.]+)$/, '$1').toLowerCase();
}

function findMatchingLibraryBg(bgObj, srcUrl = '') {
  const libBgs = getLibraryBackgrounds() || [];
  if (!libBgs.length) return null;

  const targetId = bgObj?.libId || bgObj?.id;
  if (targetId) {
    const byId = libBgs.find((b) => b.id === targetId);
    if (byId) return byId;
  }

  const normSrc = toAppSourcePath(srcUrl || bgObj?.rawImageSrc || bgObj?.imageSrc || '');
  if (normSrc && !normSrc.startsWith('blob:') && !normSrc.startsWith('data:')) {
    const exact = libBgs.find((b) => toAppSourcePath(b.imageSrc) === normSrc);
    if (exact) return exact;
    const baseName = stripViteHash(normSrc);
    if (baseName) {
      const byName = libBgs.find((b) => stripViteHash(b.imageSrc) === baseName);
      if (byName) return byName;
    }
  }
  return null;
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

export async function renderCroppedImageFromMeta(src, cropMeta) {
  if (!src || !cropMeta) return src;
  try {
    const img = new Image();
    if (!src.startsWith('data:') && !src.startsWith('blob:')) {
      img.crossOrigin = 'anonymous';
    }
    img.src = src;
    await img.decode();

    const rot = cropMeta.rot || 0;
    const isRot90 = rot % 180 !== 0;
    const srcW = isRot90 ? img.naturalHeight : img.naturalWidth;
    const srcH = isRot90 ? img.naturalWidth : img.naturalHeight;
    if (!srcW || !srcH) return src;

    const tCan = document.createElement('canvas');
    tCan.width = srcW;
    tCan.height = srcH;
    const tCtx = tCan.getContext('2d');
    tCtx.translate(srcW / 2, srcH / 2);
    tCtx.rotate((rot * Math.PI) / 180);
    tCtx.scale(cropMeta.flipH ? -1 : 1, cropMeta.flipV ? -1 : 1);
    tCtx.drawImage(img, -img.naturalWidth / 2, -img.naturalHeight / 2);

    const sx = Math.max(0, (cropMeta.xPct || 0) * srcW);
    const sy = Math.max(0, (cropMeta.yPct || 0) * srcH);
    const sw = Math.max(2, (cropMeta.wPct || 1) * srcW);
    const sh = Math.max(2, (cropMeta.hPct || 1) * srcH);

    const sc = Math.min(1, 1440 / Math.max(sw, sh));
    const outW = Math.max(1, Math.round(sw * sc));
    const outH = Math.max(1, Math.round(sh * sc));

    const out = document.createElement('canvas');
    out.width = outW;
    out.height = outH;
    const oCtx = out.getContext('2d');
    if (cropMeta.circleMode) {
      oCtx.beginPath();
      oCtx.ellipse(outW / 2, outH / 2, outW / 2, outH / 2, 0, 0, Math.PI * 2);
      oCtx.closePath();
      oCtx.clip();
    }
    oCtx.drawImage(tCan, sx, sy, sw, sh, 0, 0, outW, outH);

    const blob = await new Promise((resolve) => out.toBlob(resolve, 'image/png'));
    return blob ? URL.createObjectURL(blob) : out.toDataURL('image/png');
  } catch {
    return src;
  }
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

  const libBgs = getLibraryBackgrounds();
  const libBgSrcs = buildSourceSet(libBgs, ['imageSrc', 'src']);
  const libStickerSrcs = buildSourceSet(getLibraryStickers(), ['src']);
  const libFonts = getLibraryFonts() || [];

  // ক্রপ করা ছবির বদলে মেইন (Uncropped) ব্যাকগ্রাউন্ড + bgCrop ডেটা JSON-এ সংরক্ষণ
  const mainBgSrc = cleanBg.rawImageSrc || cleanBg.imageSrc;
  delete cleanBg.rawImageSrc;

  if (cleanBg.useImage && mainBgSrc) {
    const matchedLib = findMatchingLibraryBg(cleanBg, mainBgSrc);
    if (matchedLib) {
      cleanBg.libId = matchedLib.id;
      cleanBg.imageSrc = toAppSourcePath(matchedLib.imageSrc);
      delete cleanBg.imageAsset;
    } else if (isUserUploadedSrc(mainBgSrc, libBgSrcs)) {
      try {
        const bgBlob = await srcToBlob(mainBgSrc);
        const ext = getExtFromMime(bgBlob.type, 'jpg');
        const assetPath = `assets/backgrounds/bg.${ext}`;
        zip.file(assetPath, bgBlob);
        cleanBg.imageAsset = assetPath;
        delete cleanBg.imageSrc;
      } catch (err) {
        console.warn('Background image pack skipped:', err);
      }
    } else {
      cleanBg.imageSrc = toAppSourcePath(mainBgSrc);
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
        const safeBase = fontName.replace(/[^a-zA-Z0-9_-]/g, '_').replace(/^_+|_+$/g, '') || 'font';
        const ext = fontData.ext || 'ttf';
        const assetPath = `assets/fonts/${safeBase}_${fontIdx}.${ext}`;
        zip.file(assetPath, fontData.buffer);
        fontAssets.push({ name: fontName, ext, asset: assetPath });
      } else {
        const libFont = libFonts.find((f) => f.name === fontName);
        if (libFont) {
          appFontSources.push({ name: fontName, src: libFont.url ? toAppSourcePath(libFont.url) : null });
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

  const thumbFile = zip.file('thumbnail.png') || zip.file('thumbnail.jpg') || zip.file('thumbnail.webp');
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

  let mainBgSrc = restoredBg.imageSrc || null;
  if (restoredBg.imageAsset) {
    const bgZipFile = zip.file(restoredBg.imageAsset);
    if (bgZipFile) {
      const blob = await bgZipFile.async('blob');
      mainBgSrc = URL.createObjectURL(blob);
    }
    delete restoredBg.imageAsset;
  } else if (restoredBg.useImage) {
    const matchedLib = findMatchingLibraryBg(restoredBg, mainBgSrc);
    if (matchedLib?.imageSrc) {
      mainBgSrc = matchedLib.imageSrc;
      restoredBg.libId = matchedLib.id;
    }
  }

  if (mainBgSrc) {
    restoredBg.rawImageSrc = mainBgSrc;
    restoredBg.imageSrc = restoredBg.bgCrop
      ? await renderCroppedImageFromMeta(mainBgSrc, restoredBg.bgCrop)
      : mainBgSrc;
  }

  const restoredLayers = await Promise.all(
    (projectData.layers || []).map(async (layer) => {
      const copy = { ...layer };
      if (copy.srcAsset) {
        const assetFile = zip.file(copy.srcAsset);
        if (assetFile) copy.src = URL.createObjectURL(await assetFile.async('blob'));
        delete copy.srcAsset;
      }
      if (copy.rawSrcAsset) {
        const rawFile = zip.file(copy.rawSrcAsset);
        if (rawFile) copy.rawSrc = URL.createObjectURL(await rawFile.async('blob'));
        delete copy.rawSrcAsset;
      }
      if (copy.textureAsset) {
        const texFile = zip.file(copy.textureAsset);
        if (texFile) copy.textureSrc = URL.createObjectURL(await texFile.async('blob'));
        delete copy.textureAsset;
      }
      if (copy.maskImageAsset) {
        const maskFile = zip.file(copy.maskImageAsset);
        if (maskFile) copy.maskImageSrc = URL.createObjectURL(await maskFile.async('blob'));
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
        await registerSessionAdpFont(meta.name, meta.ext || 'ttf', await fFile.async('arraybuffer'));
      } catch (err) {
        console.warn('v2 font load failed:', meta.name, err);
      }
    }
  }

  const fontEntries = Object.keys(zip.files).filter(
    (name) => name.startsWith('assets/fonts/') && !zip.files[name].dir && !loadedPaths.has(name)
  );
  for (const fontPath of fontEntries) {
    try {
      const fileName = fontPath.split('/').pop();
      const ext = (fileName.split('.').pop() || 'ttf').toLowerCase();
      const fontName = fileName.replace(/\.[^/.]+$/, '').replace(/[_]+/g, ' ').trim();
      await registerSessionAdpFont(fontName, ext, await zip.file(fontPath).async('arraybuffer'));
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
