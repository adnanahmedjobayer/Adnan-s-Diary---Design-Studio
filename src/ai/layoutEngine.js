import { pickPairedFonts } from './fontVisionAnalyzer';

export function buildNeuralBgPatch(bgConfig, nnPrediction) {
  if (!bgConfig || bgConfig.transparent || !nnPrediction) return null;

  const v = Math.max(0, Math.min(0.92, nnPrediction.bgVignette ?? 0.5));
  const overlayGradient =
    v <= 0.08
      ? 'none'
      : `radial-gradient(circle, rgba(0,0,0,${(v * 0.22).toFixed(2)}) 35%, rgba(0,0,0,${v.toFixed(2)}) 100%)`;

  return {
    ...bgConfig,
    overlayGradient
  };
}

function estimateBoxPct(layer, vision) {
  const previewW = vision?.previewW || 260;
  const previewH = vision?.previewH || 260;
  const fSize = layer.fontSize || 22;
  const padX = layer.paddingX ?? 0;
  const padY = layer.paddingY ?? 0;
  const boxW = layer.width || previewW * 0.78;
  let lines = (layer.text || ' ').split('\n').length;

  if (vision?.ctx) {
    vision.ctx.font = `${layer.isItalic ? 'italic ' : ''}${layer.isBold === false ? 400 : 700} ${fSize}px "${layer.font || 'sans-serif'}", sans-serif`;
    const maxAllow = Math.max(40, boxW - padX * 2);
    let totalLines = 0;
    for (const rl of (layer.text || ' ').split('\n')) {
      const w = vision.ctx.measureText(rl || ' ').width;
      totalLines += Math.max(1, Math.ceil(w / Math.max(40, maxAllow)));
    }
    lines = totalLines;
  }

  const lineH = fSize * (layer.lineHeight ?? 1.2);
  const hPx = Math.max(fSize, (lines - 1) * lineH + fSize + padY * 2);
  return {
    wPct: (boxW / previewW) * 100,
    hPct: (hPx / previewH) * 100
  };
}

function computeSmartFontSize(text, rawPredictedSize, isHead) {
  const clean = (text || '').trim();
  const len = clean.length;
  const lineCount = clean.split('\n').length;
  let maxCap = isHead ? 42 : 24;
  let minCap = isHead ? 15 : 12;
  if (len > 80 || lineCount >= 4) {
    maxCap = isHead ? 21 : 16;
  } else if (len > 40 || lineCount >= 2) {
    maxCap = isHead ? 28 : 19;
  }
  return Math.max(minCap, Math.min(maxCap, Math.round(rawPredictedSize)));
}

export function applyNeuralDesignToLayers({
  curLayers = [],
  vision,
  nnPrediction,
  fontDnaMap,
  variantIndex = 0,
  mode = 'all',
  addAccents = false
}) {
  if (!nnPrediction) return curLayers;

  const baseLayers = curLayers.filter((l) => !l.aiGenerated);
  const unlockedTexts = baseLayers
    .filter((l) => l.visible !== false && !l.locked && l.type === 'text')
    .sort((a, b) => a.y - b.y);

  if (!unlockedTexts.length) return baseLayers;

  const doLayout = mode === 'all' || mode === 'layout';
  const doStyle = mode === 'all' || mode === 'style';
  const doFont = mode === 'all' || mode === 'font';

  const headHex = nnPrediction.headHex || '#f8fafc';
  const subHex = nnPrediction.subHex || '#ffffff';
  const grad2Hex = nnPrediction.grad2Hex || headHex;
  const gradCss = `linear-gradient(135deg, ${headHex} 0%, ${grad2Hex} 100%)`;

  const shadowPatch = nnPrediction.shadowEnabled
    ? {
        shadow: true,
        shadowColor: `rgba(${nnPrediction.shadowR ?? 0},${nnPrediction.shadowG ?? 0},${nnPrediction.shadowB ?? 0},0.86)`,
        shadowBlur: Math.max(3, nnPrediction.shadowBlur ?? 10),
        shadowX: 0,
        shadowY: 3
      }
    : { shadow: false };

  const strokePatch = nnPrediction.strokeEnabled
    ? {
        strokeEnabled: true,
        strokeColor: nnPrediction.strokeHex || '#0f172a',
        strokeWidth: Math.max(1, Math.min(4, nnPrediction.strokeWidth ?? 2))
      }
    : { strokeEnabled: false };

  const headText = unlockedTexts[0]?.text || '';
  const subText = unlockedTexts.length >= 2 ? unlockedTexts[unlockedTexts.length - 1]?.text || '' : '';
  const { headFont, subFont } = pickPairedFonts(
    fontDnaMap,
    nnPrediction.headFontStyle,
    nnPrediction.subFontStyle,
    {
      headNeedBn: /[\u0980-\u09FF]/.test(headText),
      subNeedBn: /[\u0980-\u09FF]/.test(subText),
      rankIndex: variantIndex
    }
  );

  const totalCount = unlockedTexts.length;
  const mainIndex = totalCount >= 3 ? 1 : 0;

  const draftPatches = unlockedTexts.map((t, idx) => {
    const isMain = idx === mainIndex;
    const isTopTag = totalCount >= 3 && idx === 0;
    const pickedFont = isMain ? headFont : subFont;

    let patch = { ...t };

    if (doFont) {
      patch.font = pickedFont || t.font;
      patch.isBold = isMain ? nnPrediction.headBold : isTopTag ? true : nnPrediction.subBold;
      patch.isItalic = isMain ? nnPrediction.headItalic : isTopTag ? false : nnPrediction.subItalic;
    }

    if (doLayout) {
      let rawX = isMain ? nnPrediction.headX : nnPrediction.subX;
      let rawY = isMain ? nnPrediction.headY : nnPrediction.subY;
      if (totalCount >= 3) {
        rawX = nnPrediction.headX;
      }

      const nextAlign = isMain ? nnPrediction.headAlign : nnPrediction.subAlign;
      const widthRatio = isMain ? nnPrediction.headWidthRatio : nnPrediction.subWidthRatio;
      const cleanStr = (t.text || '').trim();
      const shortSingleLine = cleanStr.length <= 28 && !cleanStr.includes('\n');
      const nextWidth = shortSingleLine ? null : Math.round(vision.previewW * widthRatio);

      const baseTargetSize = isMain
        ? nnPrediction.headSize
        : isTopTag
        ? Math.max(12, Math.round(nnPrediction.subSize * 0.85))
        : nnPrediction.subSize;

      patch.x = rawX;
      patch.y = rawY;
      patch.align = nextAlign;
      patch.width = nextWidth;
      patch.fontSize = computeSmartFontSize(t.text, baseTargetSize, isMain);
      patch.lineHeight = isMain ? nnPrediction.headLineHeight : nnPrediction.subLineHeight;
      patch.letterSpacing = isMain ? nnPrediction.headLetterSpacing : isTopTag ? 1.5 : 0;
    }

    if (doStyle) {
      const useCardBg = isMain ? Boolean(nnPrediction.headCardBg) : Boolean(nnPrediction.subCardBg);
      patch.textBgEnabled = useCardBg;
      patch.textBgColor = nnPrediction.headCardColor || 'rgba(15, 23, 42, 0.68)';
      patch.textBgRadius = 10;
      patch.paddingX = useCardBg ? 12 : 0;
      patch.paddingY = useCardBg ? 7 : 0;
      patch = {
        ...patch,
        ...shadowPatch,
        ...(isMain ? strokePatch : { strokeEnabled: false }),
        opacity: isTopTag ? 0.82 : 1
      };

      if (isMain && nnPrediction.useGradient) {
        patch.colorMode = 'gradient';
        patch.textureSrc = null;
        patch.gradCss = gradCss;
        patch.gradAngle = 135;
        patch.gradColor1 = headHex;
        patch.gradColor2 = grad2Hex;
        patch.gradStops = [
          { color: headHex, pos: 0 },
          { color: grad2Hex, pos: 100 }
        ];
      } else {
        patch.colorMode = 'solid';
        patch.textureSrc = null;
        patch.color = isMain ? headHex : subHex;
      }
    }

    const box = estimateBoxPct(patch, vision);
    if (doLayout) {
      const halfW = Math.min(44, box.wPct / 2);
      const halfH = Math.min(42, box.hPct / 2);
      patch.x = Number(Math.max(halfW + 4, Math.min(96 - halfW, patch.x)).toFixed(1));
      patch.y = Number(Math.max(halfH + 4, Math.min(96 - halfH, patch.y)).toFixed(1));
    }

    return { patch, box };
  });

  if (doLayout && draftPatches.length === 2) {
    const h = draftPatches[0];
    const s = draftPatches[1];
    const hHalfH = h.box.hPct / 2;
    const sHalfH = s.box.hPct / 2;
    const hHalfW = h.box.wPct / 2;
    const sHalfW = s.box.wPct / 2;

    const xOverlaps = Math.abs(h.patch.x - s.patch.x) < (hHalfW + sHalfW) * 0.85;
    const minSepY = hHalfH + sHalfH + (addAccents ? 7.5 : 3.5);
    const dy = s.patch.y - h.patch.y;

    if (xOverlaps && Math.abs(dy) < minSepY) {
      if (dy >= 0) {
        const pushedY = h.patch.y + minSepY;
        if (pushedY + sHalfH <= 96) {
          s.patch.y = Number(pushedY.toFixed(1));
        } else {
          const pullHeadY = Math.max(hHalfH + 4, 96 - sHalfH - minSepY);
          h.patch.y = Number(pullHeadY.toFixed(1));
          s.patch.y = Number(Math.min(96 - sHalfH, pullHeadY + minSepY).toFixed(1));
        }
      } else {
        const pushedY = h.patch.y - minSepY;
        if (pushedY - sHalfH >= 4) {
          s.patch.y = Number(pushedY.toFixed(1));
        }
      }
    }
  } else if (doLayout && draftPatches.length >= 3) {
    const gap = addAccents ? 5.2 : 3.8;
    const totalH =
      draftPatches.reduce((acc, d) => acc + d.box.hPct, 0) +
      gap * (draftPatches.length - 1);
    const centerAnchor = Math.max(
      4 + totalH / 2,
      Math.min(96 - totalH / 2, (nnPrediction.headY + nnPrediction.subY) / 2)
    );
    let cursorY = Math.max(4, centerAnchor - totalH / 2);
    for (const d of draftPatches) {
      d.patch.y = Number(Math.min(96 - d.box.hPct / 2, cursorY + d.box.hPct / 2).toFixed(1));
      cursorY += d.box.hPct + gap;
    }
  }

  const textUpdates = new Map(draftPatches.map((d) => [d.patch.id, d.patch]));
  const updatedLayers = baseLayers.map((l) => (textUpdates.has(l.id) ? textUpdates.get(l.id) : l));

  if (addAccents && mode !== 'font' && draftPatches.length >= 1 && !nnPrediction.headCardBg) {
    let accentLayer = null;
    if (draftPatches.length >= 2) {
      const topItem = draftPatches[mainIndex];
      const botItem = draftPatches[draftPatches.length - 1];
      const midY = (topItem.patch.y + botItem.patch.y) / 2;
      accentLayer = {
        id: 'ai_accent_divider',
        aiGenerated: true,
        type: 'shape',
        label: 'AI Accent',
        shapeId: variantIndex % 2 === 0 ? 'divider-flower' : 'underline-wave',
        x: topItem.patch.x,
        y: Number(Math.max(8, Math.min(92, midY)).toFixed(1)),
        width: 108,
        height: 18,
        color: nnPrediction.subHex || headHex,
        opacity: 0.78,
        z: 1
      };
    } else {
      const onlyItem = draftPatches[0];
      const yBelow = Math.min(92, onlyItem.patch.y + onlyItem.box.hPct / 2 + 5.5);
      accentLayer = {
        id: 'ai_accent_wave',
        aiGenerated: true,
        type: 'shape',
        label: 'AI Accent',
        shapeId: 'underline-wave',
        x: onlyItem.patch.x,
        y: Number(yBelow.toFixed(1)),
        width: 112,
        height: 18,
        color: headHex,
        opacity: 0.75,
        z: 1
      };
    }

    if (accentLayer) {
      const firstTextIdx = updatedLayers.findIndex((l) => l.type === 'text');
      if (firstTextIdx >= 0) {
        updatedLayers.splice(firstTextIdx, 0, accentLayer);
      } else {
        updatedLayers.unshift(accentLayer);
      }
    }
  }

  return updatedLayers;
}
