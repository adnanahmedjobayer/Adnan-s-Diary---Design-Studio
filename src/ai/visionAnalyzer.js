import { parseAnyColor, parseGradientCss } from '../color/colorPalette';
import { drawPatternOnCanvas } from '../utils/patternMaker';
import { resolveMoodFilter } from '../utils/moodFilters';

const visionCache = new Map();

export function parseColorRgb(colorStr = '') {
  const parsed = parseAnyColor(colorStr);
  if (parsed) return { r: parsed.r, g: parsed.g, b: parsed.b, a: parsed.a };
  return null;
}

export function rgbToHex(r, g, b) {
  return (
    '#' +
    [r, g, b]
      .map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0'))
      .join('')
  );
}

export function getRelativeLum(r, g, b) {
  const toLin = (c) => {
    const v = c / 255;
    return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * toLin(r) + 0.7152 * toLin(g) + 0.0722 * toLin(b);
}

export function contrastRatioFromRgb(c1, c2) {
  const l1 = getRelativeLum(c1.r, c1.g, c1.b);
  const l2 = getRelativeLum(c2.r, c2.g, c2.b);
  const hi = Math.max(l1, l2);
  const lo = Math.min(l1, l2);
  return (hi + 0.05) / (lo + 0.05);
}

export function sampleRegionStats(vision, xNorm = 0.5, yNorm = 0.5, wNorm = 0.45, hNorm = 0.18) {
  const grid = vision?.calmGrid64;
  if (!grid || grid.length !== 64) {
    const lum = vision?.avgLum ?? 0.15;
    return {
      r: lum < 0.45 ? 18 : 235,
      g: lum < 0.45 ? 24 : 238,
      b: lum < 0.45 ? 38 : 242,
      lum,
      minCalm: 0.75,
      avgCalm: 0.8,
      lumSpread: 0.1
    };
  }

  const x0 = Math.max(0, Math.min(7, Math.floor((xNorm - wNorm / 2) * 8)));
  const x1 = Math.max(x0, Math.min(7, Math.floor((xNorm + wNorm / 2) * 8)));
  const y0 = Math.max(0, Math.min(7, Math.floor((yNorm - hNorm / 2) * 8)));
  const y1 = Math.max(y0, Math.min(7, Math.floor((yNorm + hNorm / 2) * 8)));

  let rSum = 0;
  let gSum = 0;
  let bSum = 0;
  let lumSum = 0;
  let calmSum = 0;
  let minCalm = 1;
  let minLum = 1;
  let maxLum = 0;
  let count = 0;

  for (let gy = y0; gy <= y1; gy++) {
    for (let gx = x0; gx <= x1; gx++) {
      const c = grid[gy * 8 + gx];
      if (!c) continue;
      rSum += c.r;
      gSum += c.g;
      bSum += c.b;
      lumSum += c.lum;
      calmSum += c.calm;
      if (c.calm < minCalm) minCalm = c.calm;
      if (c.lum < minLum) minLum = c.lum;
      if (c.lum > maxLum) maxLum = c.lum;
      count++;
    }
  }

  const n = Math.max(1, count);
  return {
    r: Math.round(rSum / n),
    g: Math.round(gSum / n),
    b: Math.round(bSum / n),
    lum: lumSum / n,
    minCalm,
    avgCalm: calmSum / n,
    lumSpread: Math.max(0, maxLum - minLum)
  };
}

function summarizeVal(s) {
  if (!s || typeof s !== 'string') return '';
  return s.length > 96 ? `${s.length}:${s.slice(0, 32)}:${s.slice(-24)}` : s;
}

function buildVisionCacheKey(bgConfig, cw, ch, obstacles) {
  try {
    const bgLite = bgConfig
      ? {
          t: !!bgConfig.transparent,
          u: !!bgConfig.useImage,
          img: summarizeVal(bgConfig.imageSrc),
          op: bgConfig.imageOpacity ?? 0.65,
          bl: bgConfig.blur ?? 0,
          br: bgConfig.brightness ?? 100,
          ct: bgConfig.contrast ?? 100,
          gr: summarizeVal(bgConfig.gradient),
          ov: bgConfig.overlayGradient || 'none',
          pat: bgConfig.pattern || null,
          mood: bgConfig.moodFilter || null
        }
      : null;
    const obLite = obstacles.map((o) => `${o.x.toFixed(1)},${o.y.toFixed(1)},${o.wPct.toFixed(1)},${o.hPct.toFixed(1)}`);
    return JSON.stringify({ cw, ch, bg: bgLite, ob: obLite });
  } catch {
    return null;
  }
}

export async function analyzeCanvasVision(bgConfig, canvasSize, layers = []) {
  const cw = canvasSize?.width || 1080;
  const ch = canvasSize?.height || 1080;
  const ratio = cw / ch;
  const previewW = ratio >= 1 ? 330 : Math.max(140, Math.round(330 * ratio));
  const previewH = ratio >= 1 ? Math.max(140, Math.round(330 / ratio)) : 330;

  const obstacles = (layers || [])
    .filter((l) => l.visible !== false && l.type !== 'text' && !l.aiGenerated)
    .map((l) => ({
      x: l.x ?? 50,
      y: l.y ?? 50,
      wPct: ((l.width || 110) / previewW) * 100,
      hPct: ((l.height || l.width || 110) / previewH) * 100
    }));

  const cacheKey = buildVisionCacheKey(bgConfig, cw, ch, obstacles);
  if (cacheKey && visionCache.has(cacheKey)) {
    return visionCache.get(cacheKey);
  }

  const w = 160;
  const h = 160;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });

  const saveAndReturn = (res) => {
    if (cacheKey) {
      if (visionCache.size >= 8) {
        visionCache.delete(visionCache.keys().next().value);
      }
      visionCache.set(cacheKey, res);
    }
    return res;
  };

  if (!bgConfig || bgConfig.transparent) {
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(0, 0, w, h);
    const spatial96 = [];
    const calmGrid16 = [];
    const calmGrid64 = [];
    for (let i = 0; i < 16; i++) {
      spatial96.push(0.06, 0.09, 0.16, 0.08, 0, 0);
      calmGrid16.push({
        gx: i % 4,
        gy: Math.floor(i / 4),
        cx: (i % 4) * 25 + 12.5,
        cy: Math.floor(i / 4) * 25 + 12.5,
        lum: 0.08,
        r: 15,
        g: 23,
        b: 42,
        calm: 0.95
      });
    }
    for (let i = 0; i < 64; i++) {
      calmGrid64.push({
        gx: i % 8,
        gy: Math.floor(i / 8),
        cx: (i % 8) * 12.5 + 6.25,
        cy: Math.floor(i / 8) * 12.5 + 6.25,
        lum: 0.08,
        r: 15,
        g: 23,
        b: 42,
        calm: 0.95
      });
    }
    return saveAndReturn({
      transparent: true,
      ratio,
      previewW,
      previewH,
      ctx,
      canvas,
      spatial96,
      calmGrid16,
      calmGrid64,
      bestCalm: { x: 50, y: 45, calm: 0.95, lum: 0.08 },
      obstacles,
      palette: [
        { hex: '#f8fafc', label: 'Crisp White' },
        { hex: '#38bdf8', label: 'Sky Blue' },
        { hex: '#fde047', label: 'Gold' },
        { hex: '#fda4af', label: 'Rose' }
      ],
      isDark: true,
      avgLum: 0.08,
      warmth: 0.45
    });
  }

  const bgMood = resolveMoodFilter(bgConfig.moodFilter);
  const bgCan = bgMood.filterParts.length ? document.createElement('canvas') : canvas;
  if (bgCan !== canvas) {
    bgCan.width = w;
    bgCan.height = h;
  }
  const bCtx = bgCan.getContext('2d', { willReadFrequently: true });

  const gradStr = bgConfig.gradient || '';
  const parsed = parseGradientCss(gradStr);
  if (parsed && parsed.stops.length >= 2) {
    let g;
    if (parsed.type === 'radial') {
      const cx = ((parsed.cx ?? 50) / 100) * w;
      const cy = ((parsed.cy ?? 50) / 100) * h;
      g = bCtx.createRadialGradient(cx, cy, 0, cx, cy, Math.hypot(w, h) * 0.72);
    } else {
      const rad = (((parsed.angle ?? 180) - 90) * Math.PI) / 180;
      const dx = Math.cos(rad);
      const dy = Math.sin(rad);
      const half = (Math.abs(w * dx) + Math.abs(h * dy)) / 2;
      g = bCtx.createLinearGradient(w / 2 - dx * half, h / 2 - dy * half, w / 2 + dx * half, h / 2 + dy * half);
    }
    parsed.stops.forEach((st, i) => {
      const pos = Math.max(0, Math.min(1, (st.pos ?? i / (parsed.stops.length - 1)) / 100));
      g.addColorStop(pos, st.color);
    });
    bCtx.fillStyle = g;
  } else {
    bCtx.fillStyle = gradStr || '#121722';
  }
  bCtx.fillRect(0, 0, w, h);

  let imgOk = true;
  if (bgConfig.useImage && bgConfig.imageSrc) {
    try {
      const img = new Image();
      if (!bgConfig.imageSrc.startsWith('data:') && !bgConfig.imageSrc.startsWith('blob:')) {
        img.crossOrigin = 'anonymous';
      }
      img.src = bgConfig.imageSrc;
      await img.decode();
      bCtx.save();
      bCtx.globalAlpha = bgConfig.imageOpacity ?? 0.65;
      bCtx.filter = `blur(${((bgConfig.blur ?? 0) * w) / previewW}px)`;
      const imgR = (img.naturalWidth || 1) / (img.naturalHeight || 1);
      const outR = (cw || 1) / (ch || 1);
      let dw = w, dh = h, dx = 0, dy = 0;
      if (imgR > outR) {
        dw = h * imgR;
        dx = (w - dw) / 2;
      } else {
        dh = w / imgR;
        dy = (h - dh) / 2;
      }
      bCtx.drawImage(img, dx, dy, dw, dh);
      bCtx.restore();
    } catch {
      imgOk = false;
    }
  }

  if (bgConfig.pattern && bgConfig.pattern.id && bgConfig.pattern.id !== 'none') {
    try {
      drawPatternOnCanvas(bCtx, bgConfig.pattern, w, h, w / previewW);
    } catch {}
  }

  const bf = [...bgMood.filterParts];
  if (bgConfig.brightness !== undefined && bgConfig.brightness !== 100) bf.push(`brightness(${bgConfig.brightness}%)`);
  if (bgConfig.contrast !== undefined && bgConfig.contrast !== 100) bf.push(`contrast(${bgConfig.contrast}%)`);

  if (bgCan !== canvas || bf.length) {
    const tmp = bgCan === canvas ? document.createElement('canvas') : bgCan;
    if (bgCan === canvas) {
      tmp.width = w;
      tmp.height = h;
      tmp.getContext('2d').drawImage(canvas, 0, 0);
      ctx.clearRect(0, 0, w, h);
    }
    ctx.save();
    if (bf.length) ctx.filter = bf.join(' ');
    ctx.drawImage(tmp, 0, 0);
    ctx.restore();
  }

  if (bgMood.tintCss) {
    ctx.save();
    ctx.globalCompositeOperation = bgMood.blendMode;
    ctx.fillStyle = bgMood.tintCss;
    ctx.fillRect(0, 0, w, h);
    ctx.restore();
  }

  if (bgConfig.overlayGradient && bgConfig.overlayGradient !== 'none') {
    const ov = bgConfig.overlayGradient;
    let innerA = 0.15, outerA = 0.78;
    const nums = ov.match(/0\.\d+/g);
    if (nums && nums.length >= 2) {
      innerA = Number(nums[0]);
      outerA = Number(nums[nums.length - 1]);
    }
    const vg = ctx.createRadialGradient(w / 2, h / 2, w * 0.2, w / 2, h / 2, Math.max(w, h) * 0.72);
    vg.addColorStop(0, `rgba(0,0,0,${innerA})`);
    vg.addColorStop(1, `rgba(0,0,0,${outerA})`);
    ctx.fillStyle = vg;
    ctx.fillRect(0, 0, w, h);
  }

  const grid8 = 8;
  const cell8 = Math.floor(w / grid8);
  const spatial96 = [];
  const calmGrid16 = [];
  const calmGrid64 = [];
  let totalLum = 0;
  let totalR = 0;
  let totalB = 0;
  let bestCalm = { x: 50, y: 46, calm: -1, lum: 0.15 };
  const palette = [];

  try {
    const d = ctx.getImageData(0, 0, w, h).data;

    for (let gy = 0; gy < grid8; gy++) {
      for (let gx = 0; gx < grid8; gx++) {
        const x0 = gx * cell8;
        const y0 = gy * cell8;
        let rSum = 0, gSum = 0, bSum = 0, lumSum = 0, lumSqSum = 0, edgeSum = 0, count = 0;

        for (let y = y0; y < y0 + cell8; y++) {
          for (let x = x0; x < x0 + cell8; x++) {
            const idx = (y * w + x) * 4;
            const r = d[idx] / 255;
            const g = d[idx + 1] / 255;
            const b = d[idx + 2] / 255;
            const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;

            rSum += r;
            gSum += g;
            bSum += b;
            lumSum += lum;
            lumSqSum += lum * lum;

            if (x + 1 < w) {
              const rIdx = idx + 4;
              const rLum = (0.2126 * d[rIdx] + 0.7152 * d[rIdx + 1] + 0.0722 * d[rIdx + 2]) / 255;
              edgeSum += Math.abs(lum - rLum);
            }
            if (y + 1 < h) {
              const dIdx = idx + w * 4;
              const dLum = (0.2126 * d[dIdx] + 0.7152 * d[dIdx + 1] + 0.0722 * d[dIdx + 2]) / 255;
              edgeSum += Math.abs(lum - dLum);
            }
            count++;
          }
        }

        const n = Math.max(1, count);
        const meanR = rSum / n;
        const meanG = gSum / n;
        const meanB = bSum / n;
        const meanLum = lumSum / n;
        const variance = Math.max(0, lumSqSum / n - meanLum * meanLum);
        const lumStd = Math.min(1, Math.sqrt(variance) * 3.5);
        const meanEdge = Math.min(1, (edgeSum / n) * 4.5);
        const calm = Math.max(0, Math.min(1, 1 - (meanEdge * 0.65 + lumStd * 0.35)));

        const cx = gx * 12.5 + 6.25;
        const cy = gy * 12.5 + 6.25;
        calmGrid64.push({
          gx,
          gy,
          cx,
          cy,
          meanR,
          meanG,
          meanB,
          lum: meanLum,
          lumStd,
          edge: meanEdge,
          r: Math.round(meanR * 255),
          g: Math.round(meanG * 255),
          b: Math.round(meanB * 255),
          calm
        });

        let obPenalty = 0;
        for (const ob of obstacles) {
          const hitX = Math.abs(cx - ob.x) < ob.wPct * 0.65 + 10;
          const hitY = Math.abs(cy - ob.y) < ob.hPct * 0.65 + 10;
          if (hitX && hitY) obPenalty += 0.55;
        }
        const borderPenalty = (gx === 0 || gx === 7 ? 0.16 : 0) + (gy === 0 || gy === 7 ? 0.12 : 0);
        const centerBalanceBonus = (1 - Math.abs(cx - 50) / 70) * 0.08;
        const calmScore = calm + centerBalanceBonus - borderPenalty - obPenalty;

        if (calmScore > bestCalm.calm) {
          bestCalm = {
            x: Math.max(24, Math.min(76, cx)),
            y: Math.max(18, Math.min(82, cy)),
            calm: calmScore,
            lum: meanLum
          };
        }

        totalLum += meanLum;
        totalR += meanR;
        totalB += meanB;
      }
    }

    for (let gy4 = 0; gy4 < 4; gy4++) {
      for (let gx4 = 0; gx4 < 4; gx4++) {
        let rS = 0, gS = 0, bS = 0, lS = 0, stdS = 0, edS = 0, cS = 0;
        for (let dy = 0; dy < 2; dy++) {
          for (let dx = 0; dx < 2; dx++) {
            const sub = calmGrid64[(gy4 * 2 + dy) * 8 + (gx4 * 2 + dx)];
            rS += sub.meanR;
            gS += sub.meanG;
            bS += sub.meanB;
            lS += sub.lum;
            stdS += sub.lumStd;
            edS += sub.edge;
            cS += sub.calm;
          }
        }
        spatial96.push(
          Number((rS / 4).toFixed(3)),
          Number((gS / 4).toFixed(3)),
          Number((bS / 4).toFixed(3)),
          Number((lS / 4).toFixed(3)),
          Number((stdS / 4).toFixed(3)),
          Number((edS / 4).toFixed(3))
        );
        calmGrid16.push({
          gx: gx4,
          gy: gy4,
          cx: gx4 * 25 + 12.5,
          cy: gy4 * 25 + 12.5,
          lum: lS / 4,
          r: Math.round((rS / 4) * 255),
          g: Math.round((gS / 4) * 255),
          b: Math.round((bS / 4) * 255),
          calm: cS / 4
        });
      }
    }

    let brightest = { lum: -1, r: 248, g: 250, b: 252 };
    let darkest = { lum: 2, r: 15, g: 23, b: 42 };
    let vibrant = { sat: -1, r: 56, g: 189, b: 248 };
    let warmTone = { score: -1, r: 253, g: 224, b: 71 };
    let softPastel = { score: -1, r: 226, g: 232, b: 240 };

    for (let i = 0; i < d.length; i += 32) {
      const r = d[i], g = d[i + 1], b = d[i + 2];
      const maxC = Math.max(r, g, b);
      const minC = Math.min(r, g, b);
      const lum = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
      const sat = maxC === 0 ? 0 : (maxC - minC) / maxC;

      if (lum > brightest.lum) brightest = { lum, r, g, b };
      if (lum < darkest.lum) darkest = { lum, r, g, b };
      if (sat > vibrant.sat && lum > 0.22 && lum < 0.9) vibrant = { sat, r, g, b };
      const wScore = (r - b) / 255 + sat * 0.5;
      if (wScore > warmTone.score && lum > 0.35 && lum < 0.92) warmTone = { score: wScore, r, g, b };
      const pScore = lum * 0.7 + (1 - Math.abs(sat - 0.32)) * 0.3;
      if (pScore > softPastel.score && lum > 0.55 && lum < 0.95) softPastel = { score: pScore, r, g, b };
    }

    const avgLum = totalLum / 64;
    const isDark = avgLum < 0.46;

    const candidates = [
      { hex: isDark ? '#f8fafc' : '#0f172a', label: isDark ? 'Crisp White' : 'Deep Ink' },
      { hex: rgbToHex(vibrant.r, vibrant.g, vibrant.b), label: 'Vibrant' },
      { hex: rgbToHex(warmTone.r, warmTone.g, warmTone.b), label: 'Warm Accent' },
      {
        hex: isDark
          ? rgbToHex(Math.min(255, softPastel.r + 35), Math.min(255, softPastel.g + 35), Math.min(255, softPastel.b + 35))
          : rgbToHex(darkest.r, darkest.g, darkest.b),
        label: isDark ? 'Soft Tint' : 'Dark Tone'
      },
      { hex: rgbToHex(brightest.r, brightest.g, brightest.b), label: 'Highlight' }
    ];

    const seen = new Set();
    for (const c of candidates) {
      if (!seen.has(c.hex)) {
        seen.add(c.hex);
        palette.push(c);
      }
    }

    const warmth = Math.max(0, Math.min(1, 0.5 + (totalR - totalB) / 64));
    const result = {
      transparent: false,
      ratio,
      previewW,
      previewH,
      ctx,
      canvas,
      spatial96,
      calmGrid16,
      calmGrid64,
      bestCalm,
      obstacles,
      palette,
      isDark,
      avgLum: Number(avgLum.toFixed(3)),
      warmth: Number(warmth.toFixed(3))
    };
    return imgOk ? saveAndReturn(result) : result;
  } catch {
    const fallback96 = new Array(96).fill(0.15);
    return {
      transparent: false,
      ratio,
      previewW,
      previewH,
      ctx,
      canvas,
      spatial96: fallback96,
      calmGrid16: [],
      calmGrid64: [],
      bestCalm: { x: 50, y: 48, calm: 0.8, lum: 0.15 },
      obstacles,
      palette: [{ hex: '#f8fafc', label: 'Crisp White' }],
      isDark: true,
      avgLum: 0.15,
      warmth: 0.5
    };
  }
}
