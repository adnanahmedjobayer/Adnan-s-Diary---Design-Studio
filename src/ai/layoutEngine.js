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

function splitGraphemes(str) {
  if (typeof Intl !== 'undefined' && Intl.Segmenter) {
    const seg = new Intl.Segmenter('en', { granularity: 'grapheme' });
    return Array.from(seg.segment(str), (s) => s.segment);
  }
  return Array.from(str);
}

function measureWrappedText(ctx, text, maxWidth) {
  const paragraphs = (text || ' ').split('\n');
  const lines = [];
  for (const para of paragraphs) {
    const words = para.split(' ');
    let current = '';
    for (const word of words) {
      const test = current ? `${current} ${word}` : word;
      if (ctx.measureText(test).width > maxWidth) {
        if (current) {
          lines.push(current);
          current = '';
        }
        if (ctx.measureText(word).width > maxWidth) {
          const chars = splitGraphemes(word);
          let chunk = '';
          for (const ch of chars) {
            const tChunk = chunk + ch;
            if (ctx.measureText(tChunk).width > maxWidth && chunk) {
              lines.push(chunk);
              chunk = ch;
            } else {
              chunk = tChunk;
            }
          }
          current = chunk;
        } else {
          current = word;
        }
      } else {
        current = test;
      }
    }
    lines.push(current);
  }
  const widest = Math.max(20, ...lines.map((ln) => ctx.measureText(ln || ' ').width));
  return { lines, widest };
}

function estimateBoxPct(layer, vision, fontDna = null) {
  const previewW = vision?.previewW || 260;
  const previewH = vision?.previewH || 260;
  const fSize = layer.fontSize || 22;
  const padX = layer.paddingX ?? 0;
  const padY = layer.paddingY ?? 0;
  const maxWrapW = (layer.width || previewW * 0.88) - padX * 2;
  let lineCount = (layer.text || ' ').split('\n').length;
  let boxW = layer.width || previewW * 0.78;

  if (vision?.ctx) {
    vision.ctx.save();
    vision.ctx.font = `${layer.isItalic ? 'italic ' : ''}${layer.isBold === false ? 400 : 700} ${fSize}px "${layer.font || 'sans-serif'}", sans-serif`;
    if ('letterSpacing' in vision.ctx) {
      vision.ctx.letterSpacing = `${layer.letterSpacing ?? 0}px`;
    }
    const res = measureWrappedText(vision.ctx, layer.text || ' ', Math.max(36, maxWrapW));
    vision.ctx.restore();
    lineCount = res.lines.length;
    boxW = Math.min(previewW * 0.94, res.widest + padX * 2 + 4);
  }

  const heightScale = fontDna?.heightScale ?? 1;
  const lineH = fSize * Math.max(layer.lineHeight ?? 1.2, 1.05 * heightScale);
  const hPx = Math.max(fSize * heightScale, (lineCount - 1) * lineH + fSize * heightScale + padY * 2);
  return {
    wPct: (boxW / previewW) * 100,
    hPct: (hPx / previewH) * 100,
    boxPxW: boxW
  };
}

function resolveFontSizeForLayer(text, rawPredictedSize, isHead, vision, isTrained, fontDna = null) {
  const previewH = vision?.previewH || 330;
  const hRatio = Math.max(0.45, Math.min(1.15, previewH / 330));

  const wScale = fontDna?.widthScale ?? 1.0;
  const hScale = fontDna?.heightScale ?? 1.0;
  const spaceNorm = wScale * 0.62 + hScale * 0.38;
  const spaceCompensation = Math.max(0.75, Math.min(1.14, 1 / Math.pow(Math.max(0.55, spaceNorm), 0.55)));
  const adjustedSize = rawPredictedSize * spaceCompensation;

  if (isTrained) {
    const safeMin = 10;
    const safeMax = Math.max(24, Math.round(72 * hRatio));
    return Math.max(safeMin, Math.min(safeMax, Math.round(adjustedSize)));
  }

  const clean = (text || '').trim();
  const len = clean.length;
  const lineCount = clean.split('\n').length;
  let maxCap = isHead ? 42 : 24;
  const minCap = isHead ? 14 : 11;
  if (len > 90 || lineCount >= 4) {
    maxCap = isHead ? 21 : 15;
  } else if (len > 45 || lineCount >= 2) {
    maxCap = isHead ? 28 : 19;
  }
  maxCap = Math.max(minCap + 2, Math.round(maxCap * hRatio));
  const scaled = Math.round(adjustedSize * (hRatio < 0.8 ? 0.85 : 1));
  return Math.max(minCap, Math.min(maxCap, scaled));
}

function resolveLineHeightForFont(baseLh, fontDna = null) {
  if (!fontDna) return baseLh;
  const hScale = fontDna.heightScale ?? 1.0;
  const comp = fontDna.complexity ?? 0.4;
  const minNeed = hScale > 1.1 || comp > 0.62 ? 1.15 + Math.max(0, hScale - 1) * 0.45 : 1.05;
  return Number(Math.max(baseLh, minNeed).toFixed(2));
}

function resolveObstacleOverlap(patch, box, obstacles) {
  if (!obstacles || !obstacles.length) return;
  const hw = box.wPct / 2;
  const hh = box.hPct / 2;

  for (const ob of obstacles) {
    const obHw = (ob.wPct || 24) / 2;
    const obHh = (ob.hPct || 24) / 2;
    const overlapX = Math.abs(patch.x - ob.x) < hw + obHw - 2;
    const overlapY = Math.abs(patch.y - ob.y) < hh + obHh - 2;

    if (overlapX && overlapY) {
      const aboveY = ob.y - obHh - hh - 4;
      const belowY = ob.y + obHh + hh + 4;
      const canAbove = aboveY >= hh + 4;
      const canBelow = belowY <= 96 - hh;

      if (canAbove && (!canBelow || Math.abs(patch.y - aboveY) <= Math.abs(patch.y - belowY))) {
        patch.y = Number(aboveY.toFixed(1));
      } else if (canBelow) {
        patch.y = Number(belowY.toFixed(1));
      }
    }
  }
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

  const isTrained = Boolean(nnPrediction.isTrained);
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
        shadowColor: `rgba(${nnPrediction.shadowR ?? 0},${nnPrediction.shadowG ?? 0},${nnPrediction.shadowB ?? 0},0.88)`,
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
    const activeFontName = doFont ? (pickedFont || t.font) : t.font;
    const fontDna = fontDnaMap?.get(activeFontName) || null;

    let patch = { ...t };

    if (doFont) {
      patch.font = activeFontName;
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
      const shortSingleLine = cleanStr.length <= 24 && !cleanStr.includes('\n');
      const nextWidth = shortSingleLine ? null : Math.round((vision?.previewW || 330) * widthRatio);

      const baseTargetSize = isMain
        ? nnPrediction.headSize
        : isTopTag
        ? Math.max(11, Math.round(nnPrediction.subSize * 0.85))
        : nnPrediction.subSize;

      patch.x = rawX;
      patch.y = rawY;
      patch.align = nextAlign;
      patch.width = nextWidth;
      patch.fontSize = resolveFontSizeForLayer(t.text, baseTargetSize, isMain, vision, isTrained, fontDna);
      const rawLh = isMain ? nnPrediction.headLineHeight : nnPrediction.subLineHeight;
      patch.lineHeight = resolveLineHeightForFont(rawLh, fontDna);
      patch.letterSpacing = isMain ? nnPrediction.headLetterSpacing : isTopTag ? 1.5 : 0;
    }

    if (doStyle) {
      const useCardBg = isMain ? Boolean(nnPrediction.headCardBg) : Boolean(nnPrediction.subCardBg);
      patch.textBgEnabled = useCardBg;
      patch.textBgColor = nnPrediction.headCardColor || 'rgba(15, 23, 42, 0.72)';
      patch.textBgRadius = 10;
      patch.paddingX = useCardBg ? 12 : 0;
      patch.paddingY = useCardBg ? 7 : 0;
      patch = {
        ...patch,
        ...shadowPatch,
        ...(isMain ? strokePatch : { strokeEnabled: false }),
        opacity: isTopTag ? 0.84 : 1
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

    let box = estimateBoxPct(patch, vision, fontDna);

    if ((doLayout || doFont) && box.wPct > 90) {
      const shrink = 86 / box.wPct;
      if (patch.width === null) {
        if (shrink >= 0.82) {
          patch.fontSize = Math.max(10, Math.floor((patch.fontSize || 22) * shrink));
        } else {
          patch.width = Math.round((vision?.previewW || 330) * 0.86);
        }
        box = estimateBoxPct(patch, vision, fontDna);
      }
    }

    if (doLayout) {
      const halfW = Math.min(44, box.wPct / 2);
      const halfH = Math.min(42, box.hPct / 2);
      patch.x = Number(Math.max(halfW + 3, Math.min(97 - halfW, patch.x)).toFixed(1));
      patch.y = Number(Math.max(halfH + 3, Math.min(97 - halfH, patch.y)).toFixed(1));
      if (!isTrained) {
        resolveObstacleOverlap(patch, box, vision?.obstacles);
      }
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
    const minSepY = hHalfH + sHalfH + (addAccents ? 8.0 : 3.2);
    const dy = s.patch.y - h.patch.y;

    if (xOverlaps && Math.abs(dy) < minSepY) {
      if (dy >= 0) {
        const pushedY = h.patch.y + minSepY;
        if (pushedY + sHalfH <= 97) {
          s.patch.y = Number(pushedY.toFixed(1));
        } else {
          const pullHeadY = Math.max(hHalfH + 3, 97 - sHalfH - minSepY);
          h.patch.y = Number(pullHeadY.toFixed(1));
          s.patch.y = Number(Math.min(97 - sHalfH, pullHeadY + minSepY).toFixed(1));
        }
      } else {
        const pushedY = h.patch.y - minSepY;
        if (pushedY - sHalfH >= 3) {
          s.patch.y = Number(pushedY.toFixed(1));
        }
      }
    }
  } else if (doLayout && draftPatches.length >= 3) {
    const gap = addAccents ? 5.6 : 4.0;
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
    const headBoxW = draftPatches[mainIndex]?.box?.boxPxW || 160;
    const accentW = Math.max(76, Math.min(168, Math.round(headBoxW * 0.65)));
    let accentLayer = null;

    if (draftPatches.length >= 2) {
      const topItem = draftPatches[mainIndex];
      const botItem = draftPatches[draftPatches.length - 1];
      const topBottomEdge = topItem.patch.y + topItem.box.hPct / 2;
      const botTopEdge = botItem.patch.y - botItem.box.hPct / 2;
      const midY = (topBottomEdge + botTopEdge) / 2;
      accentLayer = {
        id: 'ai_accent_divider',
        aiGenerated: true,
        type: 'shape',
        label: 'AI Accent',
        shapeId: variantIndex % 2 === 0 ? 'divider-flower' : 'underline-wave',
        x: topItem.patch.x,
        y: Number(Math.max(8, Math.min(92, midY)).toFixed(1)),
        width: accentW,
        height: 18,
        color: nnPrediction.subHex || headHex,
        opacity: 0.8,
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
        width: accentW,
        height: 18,
        color: headHex,
        opacity: 0.78,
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
