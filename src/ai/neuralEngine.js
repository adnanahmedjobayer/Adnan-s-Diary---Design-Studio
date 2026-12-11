import { getFontDnaCatalog } from './fontVisionAnalyzer';
import {
  contrastRatioFromRgb,
  parseColorRgb,
  rgbToHex,
  sampleRegionStats
} from './visionAnalyzer';
import { scoreCandidatesWithUserTaste } from './userTasteEngine';

const IDB_ACTOR_URL = 'indexeddb://adnans-design-actor-v13';
const IDB_CRITIC_URL = 'indexeddb://adnans-design-critic-v13';
const CUSTOM_SAMPLES_KEY = 'adnans_nn_actor_samples_v13';
const CUSTOM_CRITIC_KEY = 'adnans_nn_critic_samples_v13';
const REMOTE_SYNC_AT_KEY = 'adnans_nn_remote_sync_at_v13';
const LOCAL_EDIT_AT_KEY = 'adnans_nn_local_edit_at_v13';

const SPATIAL_DIM = 96;
const META_DIM = 16;
const INPUT_DIM = SPATIAL_DIM + META_DIM;
const OUTPUT_DIM = 56;

const LOSS_WEIGHTS = [
  3.8, 3.8,
  3.8, 3.8, 3.8,
  2.0, 2.4, 1.4, 1.2,
  1.6, 1.6, 1.6,
  1.4, 1.2, 1.2, 1.2,
  1.8, 1.0, 1.0, 1.0, 1.2,
  1.5, 1.5, 1.5, 1.5,
  1.5, 1.5,
  1.4, 1.0, 0.9, 0.9, 0.9,
  1.4, 1.0, 0.9, 0.9, 0.9,
  3.4, 3.4,
  3.5, 3.5, 3.5,
  1.8, 2.0, 1.2,
  1.4, 1.4, 1.4,
  1.5,
  1.3, 1.3, 1.3, 1.3,
  1.3, 1.3,
  1.1
];

let tfPromise = null;
let actorPromise = null;
let criticPromise = null;
let cachedTf = null;
let cachedActor = null;
let cachedCritic = null;

function clamp(v, min = 0, max = 1) {
  return Math.max(min, Math.min(max, v));
}

export function getSyncTimestamps() {
  try {
    return {
      remoteSyncAt: Number(localStorage.getItem(REMOTE_SYNC_AT_KEY) || 0),
      localEditAt: Number(localStorage.getItem(LOCAL_EDIT_AT_KEY) || 0)
    };
  } catch {
    return { remoteSyncAt: 0, localEditAt: 0 };
  }
}

function markLocalTrainingEdited(ts = Date.now()) {
  try {
    localStorage.setItem(LOCAL_EDIT_AT_KEY, String(ts));
  } catch {}
}

function markRemoteSyncedAt(ts = Date.now()) {
  try {
    localStorage.setItem(REMOTE_SYNC_AT_KEY, String(ts));
    localStorage.setItem(LOCAL_EDIT_AT_KEY, String(ts));
  } catch {}
}

function encodeAlignOneHot(align) {
  if (align === 'left') return [0.95, 0.05, 0.05];
  if (align === 'right') return [0.05, 0.05, 0.95];
  return [0.05, 0.95, 0.05];
}

function decodeAlignOneHot(l, c, r) {
  if (l >= c && l >= r) return 'left';
  if (r >= c && r >= l) return 'right';
  return 'center';
}

function measureTextWidthRatio(layer, vision) {
  const previewW = vision?.previewW || 260;
  if (layer?.width) {
    return clamp(layer.width / previewW, 0.2, 0.94);
  }
  const ctx = vision?.ctx;
  if (!ctx) return 0.65;
  const fSize = layer.fontSize || 24;
  ctx.font = `${layer.isItalic ? 'italic ' : ''}${layer.isBold === false ? 400 : 700} ${fSize}px "${layer.font || 'sans-serif'}", sans-serif`;
  const lines = (layer.text || ' ').split('\n');
  let maxW = 40;
  for (const ln of lines) {
    maxW = Math.max(maxW, ctx.measureText(ln || ' ').width);
  }
  const padX = layer.paddingX ?? 0;
  return clamp((maxW + padX * 2) / previewW, 0.2, 0.92);
}

function cosineSim(a, b, start, end) {
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = start; i < end; i++) {
    const va = a[i] || 0;
    const vb = b[i] || 0;
    dot += va * vb;
    na += va * va;
    nb += vb * vb;
  }
  const denom = Math.sqrt(na) * Math.sqrt(nb);
  return denom > 1e-8 ? dot / denom : 0;
}

function enforceDesignPhysics(out, vision, isTrained = false) {
  const fixed = [...out];

  const fixRegionColor = (
    xNorm,
    yNorm,
    wNorm,
    hNorm,
    rIdx,
    gIdx,
    bIdx,
    cardOnIdx,
    cardRIdx,
    cardAIdx,
    shadowIdx,
    strokeIdx
  ) => {
    const reg = sampleRegionStats(vision, xNorm, yNorm, wNorm, hNorm);
    const hasCard = cardOnIdx !== null && fixed[cardOnIdx] >= 0.55;
    let surfaceRgb = { r: reg.r, g: reg.g, b: reg.b };

    if (hasCard && cardRIdx !== null) {
      const ca = clamp(fixed[cardAIdx], 0.38, 0.92);
      const cr = fixed[cardRIdx] * 255;
      const cg = fixed[cardRIdx + 1] * 255;
      const cb = fixed[cardRIdx + 2] * 255;
      surfaceRgb = {
        r: reg.r * (1 - ca) + cr * ca,
        g: reg.g * (1 - ca) + cg * ca,
        b: reg.b * (1 - ca) + cb * ca
      };
    }

    const txtRgb = {
      r: Math.round(fixed[rIdx] * 255),
      g: Math.round(fixed[gIdx] * 255),
      b: Math.round(fixed[bIdx] * 255)
    };
    const cr = contrastRatioFromRgb(txtRgb, surfaceRgb);
    const surfLum = (0.2126 * surfaceRgb.r + 0.7152 * surfaceRgb.g + 0.0722 * surfaceRgb.b) / 255;
    const isSurfaceDark = (hasCard ? surfLum : reg.lum) < 0.48;

    if (isTrained) {
      if (cr < 1.65 && shadowIdx !== null) {
        fixed[shadowIdx] = Math.max(fixed[shadowIdx], 0.85);
      }
      if (cr < 1.3) {
        if (isSurfaceDark) {
          fixed[rIdx] = 0.96;
          fixed[gIdx] = 0.97;
          fixed[bIdx] = 0.99;
        } else {
          fixed[rIdx] = 0.07;
          fixed[gIdx] = 0.1;
          fixed[bIdx] = 0.16;
        }
      }
      return;
    }

    if (cr < 4.5) {
      if (isSurfaceDark) {
        fixed[rIdx] = 0.97;
        fixed[gIdx] = 0.98;
        fixed[bIdx] = 0.99;
        if (shadowIdx !== null) fixed[shadowIdx] = Math.max(fixed[shadowIdx], 0.88);
      } else {
        fixed[rIdx] = 0.06;
        fixed[gIdx] = 0.09;
        fixed[bIdx] = 0.16;
        if (strokeIdx !== null && reg.minCalm < 0.58) {
          fixed[strokeIdx] = Math.max(fixed[strokeIdx], 0.7);
          fixed[strokeIdx + 2] = 0.97;
          fixed[strokeIdx + 3] = 0.98;
          fixed[strokeIdx + 4] = 0.99;
        }
      }
    }

    if (!hasCard && (reg.minCalm < 0.52 || reg.lumSpread > 0.34)) {
      if (shadowIdx !== null) {
        fixed[shadowIdx] = Math.max(fixed[shadowIdx], 0.86);
      }
    }
  };

  const hW = 0.2 + clamp(fixed[5]) * 0.7;
  const sW = 0.2 + clamp(fixed[42]) * 0.68;

  fixRegionColor(fixed[0], fixed[1], hW, 0.22, 9, 10, 11, 16, 17, 20, 27, 32);
  fixRegionColor(fixed[37], fixed[38], sW, 0.16, 45, 46, 47, 48, 17, 20, null, null);

  return fixed;
}

function boxOverlapArea(ax, ay, ahw, ahh, bx, by, bhw, bhh) {
  const ox = Math.max(0, Math.min(ax + ahw, bx + bhw) - Math.max(ax - ahw, bx - bhw));
  const oy = Math.max(0, Math.min(ay + ahh, by + bhh) - Math.max(ay - ahh, by - bhh));
  return ox * oy;
}

function scoreTrainedSafety(vec, hasSub) {
  let score = 0.6;
  const hx = vec[0] * 100;
  const hy = vec[1] * 100;
  const hHalfW = (0.2 + clamp(vec[5]) * 0.7) * 40;
  if (hx < 8 || hx > 92 || hy < 6 || hy > 94) score -= 0.25;

  if (hasSub) {
    const sx = vec[37] * 100;
    const sy = vec[38] * 100;
    const sHalfW = (0.2 + clamp(vec[42]) * 0.68) * 38;
    if (boxOverlapArea(hx, hy, hHalfW, 9, sx, sy, sHalfW, 7) > 28) {
      score -= 0.45;
    }
  }
  return score;
}

function scoreUntrainedPhysics(vec, vision, hasSub) {
  let score = 0.55;
  const hx = vec[0] * 100;
  const hy = vec[1] * 100;
  const hW = 0.2 + clamp(vec[5]) * 0.7;
  const hReg = sampleRegionStats(vision, vec[0], vec[1], hW, 0.22);
  const hasCard = vec[16] >= 0.55;
  const hasStroke = vec[32] >= 0.55;

  score += (hReg.avgCalm - 0.5) * (hasCard || hasStroke ? 0.16 : 0.48);
  score -= hReg.lumSpread * (hasCard ? 0.05 : 0.28);

  const hHalfW = hW * 42;
  if (hasSub) {
    const sx = vec[37] * 100;
    const sy = vec[38] * 100;
    const sW = 0.2 + clamp(vec[42]) * 0.68;
    const sReg = sampleRegionStats(vision, vec[37], vec[38], sW, 0.16);
    score += (sReg.avgCalm - 0.5) * 0.26;

    if (boxOverlapArea(hx, hy, hHalfW, 10, sx, sy, sW * 40, 8) > 25) {
      score -= 0.48;
    }
  }

  for (const ob of vision?.obstacles || []) {
    const obHw = (ob.wPct || 22) / 2;
    const obHh = (ob.hPct || 22) / 2;
    const hArea = boxOverlapArea(hx, hy, hHalfW, 10, ob.x, ob.y, obHw, obHh);
    if (hArea > 18) score -= Math.min(0.6, hArea / 220);
  }

  return score;
}

function buildUntrainedFallbacks(vision, layers = []) {
  const texts = layers.filter((l) => l.visible !== false && l.type === 'text').sort((a, b) => a.y - b.y);
  const headText = (texts[0]?.text || '').trim();
  const hasSub = texts.length >= 2;
  const isLong = headText.length > 50 || headText.split('\n').length > 2;
  const isDark = vision?.isDark ?? true;
  const calm = vision?.bestCalm || { x: 50, y: 46, lum: isDark ? 0.15 : 0.78 };
  const pal = (vision?.palette || []).map((p) => parseColorRgb(p.hex)).filter(Boolean);
  const crisp = isDark ? { r: 248, g: 250, b: 252 } : { r: 15, g: 23, b: 42 };
  const vibrant = pal[1] || { r: 56, g: 189, b: 248 };
  const warm = pal[2] || { r: 253, g: 224, b: 71 };
  const darkInk = { r: 15, g: 23, b: 42 };
  const lightInk = { r: 248, g: 250, b: 252 };

  const baseSize = isLong ? 0.22 : 0.5;
  const calmAlign = calm.x < 40 ? 'left' : calm.x > 60 ? 'right' : 'center';

  const makeVec = ({
    hx = 0.5, hy = 0.45, hAlign = 'center', hW = 0.72, hSz = baseSize, hLh = 0.35, hLs = 0.16,
    hRgb = crisp, useGrad = 0.08, g2Rgb = warm, cardOn = 0.08, cardRgb = darkInk, cardA = 0.64,
    fStyle = [0.6, 0.5, 0.15, 0.4], bold = 0.9, italic = 0.08,
    shOn = 0.85, shBlur = 0.42, shRgb = { r: 0, g: 0, b: 0 },
    stOn = 0.08, stW = 0.3, stRgb = darkInk,
    sx = 0.5, sy = 0.62, sAlign = hAlign, sW = 0.65, sSz = 0.32, sLh = 0.35,
    sRgb = crisp, sCard = 0.08, sStyle = [0.35, 0.5, 0.2, 0.3], sBold = 0.15, sItalic = 0.08,
    vig = 0.55
  }) => {
    const [hal, hac, har] = encodeAlignOneHot(hAlign);
    const [sal, sac, sar] = encodeAlignOneHot(sAlign);
    return [
      clamp(hx, 0.12, 0.88), clamp(hy, 0.1, 0.9),
      hal, hac, har,
      clamp(hW, 0.25, 0.9), clamp(hSz, 0.1, 0.9), clamp(hLh, 0.1, 0.85), clamp(hLs, 0.05, 0.7),
      hRgb.r / 255, hRgb.g / 255, hRgb.b / 255,
      useGrad, g2Rgb.r / 255, g2Rgb.g / 255, g2Rgb.b / 255,
      cardOn, cardRgb.r / 255, cardRgb.g / 255, cardRgb.b / 255, cardA,
      fStyle[0], fStyle[1], fStyle[2], fStyle[3],
      bold, italic,
      shOn, shBlur, shRgb.r / 255, shRgb.g / 255, shRgb.b / 255,
      stOn, stW, stRgb.r / 255, stRgb.g / 255, stRgb.b / 255,
      clamp(sx, 0.12, 0.88), clamp(sy, 0.1, 0.92),
      sal, sac, sar,
      clamp(sW, 0.25, 0.88), clamp(sSz, 0.1, 0.85), clamp(sLh, 0.1, 0.85),
      sRgb.r / 255, sRgb.g / 255, sRgb.b / 255,
      sCard,
      sStyle[0], sStyle[1], sStyle[2], sStyle[3],
      sBold, sItalic,
      clamp(vig, 0.05, 0.9)
    ];
  };

  const cY = clamp(calm.y / 100, 0.18, 0.82);
  const cX = clamp(calm.x / 100, 0.24, 0.76);
  const cSubY = cY > 0.68 ? cY - 0.16 : cY + 0.16;

  return [
    makeVec({ hx: cX, hy: cY, hAlign: calmAlign, sx: cX, sy: cSubY, sAlign: calmAlign, hRgb: crisp, sRgb: warm, shOn: 0.88, vig: 0.55 }),
    makeVec({ hx: 0.5, hy: hasSub ? 0.68 : 0.76, sx: 0.5, sy: 0.83, hRgb: lightInk, sRgb: warm, vig: 0.82 }),
    makeVec({ hx: 0.5, hy: 0.24, sx: 0.5, sy: 0.39, hRgb: crisp, sRgb: crisp, vig: 0.32 }),
    makeVec({ hx: 0.5, hy: hasSub ? 0.42 : 0.5, sx: 0.5, sy: 0.61, cardOn: 0.92, cardRgb: isDark ? darkInk : lightInk, hRgb: isDark ? lightInk : darkInk, sRgb: vibrant, shOn: 0.1, vig: 0.42 }),
    makeVec({ hx: 0.36, hy: hasSub ? 0.34 : 0.4, hAlign: 'left', sx: 0.36, sy: 0.52, sAlign: 'left', hRgb: crisp, sRgb: vibrant, vig: 0.5 })
  ].map((v) => enforceDesignPhysics(v, vision, false));
}

function computeClusterAttention(xVec, customSamples = []) {
  const valid = customSamples.filter(
    (s) =>
      Array.isArray(s?.x) &&
      s.x.length === INPUT_DIM &&
      Array.isArray(s?.y) &&
      s.y.length === OUTPUT_DIM
  );
  if (!valid.length) return null;

  const logits = valid.map((s) => {
    const simSpatial = cosineSim(xVec, s.x, 0, SPATIAL_DIM);
    let metaDiff = 0;
    for (let i = SPATIAL_DIM; i < INPUT_DIM; i++) {
      metaDiff += Math.abs((xVec[i] || 0) - (s.x[i] || 0));
    }
    const simMeta = 1 - metaDiff / META_DIM;
    return (simSpatial * 0.55 + simMeta * 0.45) * 14.0;
  });

  const maxLogit = Math.max(...logits);
  const exps = logits.map((l) => Math.exp(l - maxLogit));
  const sumExp = exps.reduce((a, b) => a + b, 0) || 1;
  const weights = exps.map((e) => e / sumExp);

  const ranked = valid
    .map((s, i) => ({ y: s.y, weight: weights[i] }))
    .sort((a, b) => b.weight - a.weight);

  const anchor = ranked[0].y;
  const anchorHeadAlign = decodeAlignOneHot(anchor[2], anchor[3], anchor[4]);

  const sameCluster = ranked.filter((item) => {
    const al = decodeAlignOneHot(item.y[2], item.y[3], item.y[4]);
    return al === anchorHeadAlign;
  });

  const clusterSum = sameCluster.reduce((acc, item) => acc + item.weight, 0) || 1;
  const clusterOut = new Array(OUTPUT_DIM).fill(0);
  for (const item of sameCluster) {
    const w = item.weight / clusterSum;
    for (let k = 0; k < OUTPUT_DIM; k++) {
      clusterOut[k] += w * item.y[k];
    }
  }

  return {
    clusterOut,
    anchorOut: anchor,
    rankedPrototypes: ranked.slice(0, 8).map((item) => item.y),
    sampleCount: valid.length
  };
}

function buildLearnedExplorations(primaryOut, prototypes = [], vision, count = 10) {
  const pool = [primaryOut, ...prototypes].filter(Boolean);
  if (!pool.length) return [];

  const out = [];
  for (let i = 0; i < count; i++) {
    const srcA = pool[i % pool.length];
    const srcB = pool[(i + 1 + Math.floor(Math.random() * pool.length)) % pool.length];

    if (pool.length >= 2 && i % 2 === 0) {
      const vec = [...srcA];
      const alpha = 0.3 + Math.random() * 0.4;
      vec[0] = clamp(srcA[0] * alpha + srcB[0] * (1 - alpha), 0.08, 0.92);
      vec[1] = clamp(srcA[1] * alpha + srcB[1] * (1 - alpha), 0.08, 0.92);
      vec[37] = clamp(srcA[37] * alpha + srcB[37] * (1 - alpha), 0.08, 0.92);
      vec[38] = clamp(srcA[38] * alpha + srcB[38] * (1 - alpha), 0.08, 0.92);
      vec[6] = clamp(srcA[6] * 0.6 + srcB[6] * 0.4, 0.05, 0.95);
      vec[43] = clamp(srcA[43] * 0.6 + srcB[43] * 0.4, 0.05, 0.95);

      if (i % 4 === 2) {
        for (let k = 9; k <= 36; k++) vec[k] = srcB[k];
        for (let k = 45; k <= 55; k++) vec[k] = srcB[k];
      }
      out.push(enforceDesignPhysics(vec, vision, true));
    } else {
      const vec = [...srcA];
      vec[0] = clamp(srcA[0] + (Math.random() - 0.5) * 0.14, 0.08, 0.92);
      vec[1] = clamp(srcA[1] + (Math.random() - 0.5) * 0.18, 0.08, 0.92);
      vec[37] = clamp(srcA[37] + (Math.random() - 0.5) * 0.14, 0.08, 0.92);
      vec[38] = clamp(srcA[38] + (Math.random() - 0.5) * 0.18, 0.08, 0.92);
      vec[6] = clamp(srcA[6] + (Math.random() - 0.5) * 0.1, 0.05, 0.95);
      vec[43] = clamp(srcA[43] + (Math.random() - 0.5) * 0.08, 0.05, 0.95);
      out.push(enforceDesignPhysics(vec, vision, true));
    }
  }
  return out;
}

async function getTf() {
  if (cachedTf) return cachedTf;
  if (!tfPromise) {
    tfPromise = import('@tensorflow/tfjs').then(async (tf) => {
      await tf.ready();
      cachedTf = tf;
      return tf;
    });
  }
  return tfPromise;
}

export function loadCustomSamples() {
  try {
    const raw = localStorage.getItem(CUSTOM_SAMPLES_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveCustomSamples(list) {
  try {
    localStorage.setItem(CUSTOM_SAMPLES_KEY, JSON.stringify(list.slice(-120)));
  } catch {}
}

export function loadCriticSamples() {
  try {
    const raw = localStorage.getItem(CUSTOM_CRITIC_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveCriticSamples(list) {
  try {
    localStorage.setItem(CUSTOM_CRITIC_KEY, JSON.stringify(list.slice(-180)));
  } catch {}
}

export function getCriticStats() {
  const list = loadCriticSamples();
  let likes = 0;
  let dislikes = 0;
  for (const s of list) {
    if (s?.score >= 0.5) likes++;
    else dislikes++;
  }
  return { total: list.length, likes, dislikes };
}

export function hasTrainedModelData() {
  return loadCustomSamples().length > 0;
}

function hasActiveCritic() {
  const stats = getCriticStats();
  return stats.likes > 0 && stats.dislikes > 0;
}

export async function extractFeatureVectorForDesign({ vision, layers = [] }) {
  const spatial96 =
    Array.isArray(vision.spatial96) && vision.spatial96.length === SPATIAL_DIM
      ? vision.spatial96
      : new Array(SPATIAL_DIM).fill(0.15);

  const texts = layers
    .filter((l) => l.visible !== false && l.type === 'text')
    .sort((a, b) => a.y - b.y);
  const head = texts[0];
  const sub = texts.length >= 2 ? texts[texts.length - 1] : null;

  const headStr = (head?.text || '').trim();
  const subStr = (sub?.text || '').trim();
  const combinedText = texts.map((l) => l.text || '').join(' ');

  const headLines = headStr ? headStr.split('\n').length : 1;
  const subLines = subStr ? subStr.split('\n').length : 0;

  const hasBangla = /[\u0980-\u09FF]/.test(combinedText) ? 1 : 0;
  const obstacleCount = (vision.obstacles || []).length;
  const ratioNorm = clamp(((vision.ratio || 1) - 0.5) / 1.5);

  const meta16 = [
    Number(ratioNorm.toFixed(3)),
    Number(clamp(texts.length / 4).toFixed(3)),
    sub ? 1 : 0,
    Number(clamp(headStr.length / 80).toFixed(3)),
    Number(clamp(headLines / 5).toFixed(3)),
    Number(clamp(subStr.length / 140).toFixed(3)),
    Number(clamp(subLines / 6).toFixed(3)),
    hasBangla,
    obstacleCount > 0 ? 1 : 0,
    vision.avgLum ?? 0.2,
    vision.warmth ?? 0.5,
    vision.isDark ? 1 : 0,
    Number(((vision.bestCalm?.x ?? 50) / 100).toFixed(3)),
    Number(((vision.bestCalm?.y ?? 48) / 100).toFixed(3)),
    Number((vision.bestCalm?.calm ?? 0.8).toFixed(3)),
    Number(clamp(obstacleCount / 5).toFixed(3))
  ];

  return [...spatial96, ...meta16];
}

function getBgVignetteFloat(bgConfig) {
  const ov = bgConfig?.overlayGradient || 'none';
  if (ov === 'none') return 0.04;
  const nums = ov.match(/0\.\d+/g);
  if (nums && nums.length) {
    return clamp(Number(nums[nums.length - 1]), 0.05, 0.92);
  }
  return 0.65;
}

export function extractTargetLabelsFromDesign({ vision, layers = [], fontDnaMap, bgConfig }) {
  const texts = layers
    .filter((l) => l.visible !== false && l.type === 'text')
    .sort((a, b) => a.y - b.y);
  if (!texts.length) return null;

  const head = texts[0];
  const sub = texts.length >= 2 ? texts[texts.length - 1] : null;

  const headXNorm = clamp((head.x ?? 50) / 100);
  const headYNorm = clamp((head.y ?? 40) / 100);
  const [hAL, hAC, hAR] = encodeAlignOneHot(head.align);
  const headWidthRatio = measureTextWidthRatio(head, vision);
  const headWidthNorm = clamp((headWidthRatio - 0.2) / 0.74);
  const headSizeNorm = clamp(((head.fontSize || 24) - 12) / 36);
  const headLineHNorm = clamp(((head.lineHeight ?? 1.2) - 0.95) / 0.85);
  const headLsNorm = clamp(((head.letterSpacing ?? 0) + 1) / 7);

  const headHex =
    head.colorMode === 'gradient'
      ? head.gradColor1 || head.color || '#f8fafc'
      : head.color || '#f8fafc';
  const headRgb = parseColorRgb(headHex) || { r: 248, g: 250, b: 252 };
  const useGrad = head.colorMode === 'gradient' ? 0.94 : 0.06;
  const grad2Rgb = parseColorRgb(head.gradColor2 || headHex) || headRgb;

  const headCardBg = head.textBgEnabled ? 0.94 : 0.06;
  const cardParsed = parseColorRgb(head.textBgColor || '#0f172a') || { r: 15, g: 23, b: 42, a: 0.65 };
  const cardAlpha = clamp(cardParsed.a ?? 0.68, 0.2, 0.95);

  const defaultDna = { weight: 0.5, widthRatio: 0.5, slant: 0.2, complexity: 0.4 };
  const headDna = fontDnaMap?.get(head.font) || defaultDna;
  const headBold = head.isBold === false ? 0.08 : 0.92;
  const headItalic = head.isItalic ? 0.92 : 0.08;

  const shOn = head.shadow ? 0.88 : 0.06;
  const shBlur = head.shadow ? clamp((head.shadowBlur ?? 10) / 24, 0.05, 1) : 0.1;
  const shRgb = parseColorRgb(head.shadowColor || 'rgba(0,0,0,0.88)') || { r: 0, g: 0, b: 0 };

  const stOn = head.strokeEnabled ? 0.92 : 0.06;
  const stWidth = head.strokeEnabled ? clamp(((head.strokeWidth ?? 2) - 1) / 4, 0.05, 1) : 0.2;
  const stRgb = parseColorRgb(head.strokeColor || '#0f172a') || { r: 15, g: 23, b: 42 };

  const subXNorm = clamp(((sub ? sub.x : head.x) ?? 50) / 100);
  const subYNorm = clamp(((sub ? sub.y : Math.min(92, (head.y ?? 40) + 15))) / 100);
  const [sAL, sAC, sAR] = encodeAlignOneHot(sub ? sub.align : head.align);
  const subWidthRatio = sub ? measureTextWidthRatio(sub, vision) : headWidthRatio;
  const subWidthNorm = clamp((subWidthRatio - 0.2) / 0.72);
  const subFontSize = sub?.fontSize ?? Math.round((head.fontSize || 24) * 0.68);
  const subSizeNorm = clamp((subFontSize - 11) / 17);
  const subLineHNorm = clamp(((sub?.lineHeight ?? 1.24) - 0.95) / 0.85);

  const subHex =
    sub?.colorMode === 'gradient'
      ? sub.gradColor1 || sub.color || '#ffffff'
      : sub?.color || '#ffffff';
  const subRgb = parseColorRgb(subHex) || { r: 255, g: 255, b: 255 };
  const subCardBg = sub?.textBgEnabled ? 0.94 : 0.06;
  const subDna = sub ? fontDnaMap?.get(sub.font) || headDna : headDna;
  const subBold = sub?.isBold ? 0.92 : 0.08;
  const subItalic = sub?.isItalic ? 0.92 : 0.08;

  const bgVignette = getBgVignetteFloat(bgConfig);

  return [
    Number(headXNorm.toFixed(3)),
    Number(headYNorm.toFixed(3)),
    hAL, hAC, hAR,
    Number(headWidthNorm.toFixed(3)),
    Number(headSizeNorm.toFixed(3)),
    Number(headLineHNorm.toFixed(3)),
    Number(headLsNorm.toFixed(3)),
    Number((headRgb.r / 255).toFixed(3)),
    Number((headRgb.g / 255).toFixed(3)),
    Number((headRgb.b / 255).toFixed(3)),
    useGrad,
    Number((grad2Rgb.r / 255).toFixed(3)),
    Number((grad2Rgb.g / 255).toFixed(3)),
    Number((grad2Rgb.b / 255).toFixed(3)),
    headCardBg,
    Number((cardParsed.r / 255).toFixed(3)),
    Number((cardParsed.g / 255).toFixed(3)),
    Number((cardParsed.b / 255).toFixed(3)),
    Number(cardAlpha.toFixed(3)),
    headDna.weight, headDna.widthRatio, headDna.slant, headDna.complexity,
    headBold, headItalic,
    shOn, Number(shBlur.toFixed(3)),
    Number((shRgb.r / 255).toFixed(3)),
    Number((shRgb.g / 255).toFixed(3)),
    Number((shRgb.b / 255).toFixed(3)),
    stOn, Number(stWidth.toFixed(3)),
    Number((stRgb.r / 255).toFixed(3)),
    Number((stRgb.g / 255).toFixed(3)),
    Number((stRgb.b / 255).toFixed(3)),
    Number(subXNorm.toFixed(3)),
    Number(subYNorm.toFixed(3)),
    sAL, sAC, sAR,
    Number(subWidthNorm.toFixed(3)),
    Number(subSizeNorm.toFixed(3)),
    Number(subLineHNorm.toFixed(3)),
    Number((subRgb.r / 255).toFixed(3)),
    Number((subRgb.g / 255).toFixed(3)),
    Number((subRgb.b / 255).toFixed(3)),
    subCardBg,
    subDna.weight, subDna.widthRatio, subDna.slant, subDna.complexity,
    subBold, subItalic,
    bgVignette
  ];
}

function decodePredictionVector(out, criticScore = null, isTrained = false) {
  const headAlign = decodeAlignOneHot(out[2], out[3], out[4]);
  const subAlign = decodeAlignOneHot(out[39], out[40], out[41]);
  const cardAlpha = Number(clamp(out[20], 0.25, 0.9).toFixed(2));
  const cardR = Math.round(out[17] * 255);
  const cardG = Math.round(out[18] * 255);
  const cardB = Math.round(out[19] * 255);

  return {
    isTrained,
    rawVector: out,
    criticScore,
    headX: Number(clamp(out[0] * 100, 6, 94).toFixed(1)),
    headY: Number(clamp(out[1] * 100, 6, 94).toFixed(1)),
    headAlign,
    headWidthRatio: Number((0.2 + clamp(out[5]) * 0.74).toFixed(2)),
    headSize: Math.round(12 + clamp(out[6]) * 36),
    headLineHeight: Number((0.95 + clamp(out[7]) * 0.85).toFixed(2)),
    headLetterSpacing: Number((-1 + clamp(out[8]) * 7).toFixed(1)),
    headHex: rgbToHex(out[9] * 255, out[10] * 255, out[11] * 255),
    useGradient: out[12] >= 0.55,
    grad2Hex: rgbToHex(out[13] * 255, out[14] * 255, out[15] * 255),
    headCardBg: out[16] >= 0.55,
    headCardColor: `rgba(${cardR}, ${cardG}, ${cardB}, ${cardAlpha})`,
    headFontStyle: {
      weight: out[21],
      widthRatio: out[22],
      slant: out[23],
      complexity: out[24]
    },
    headBold: out[25] >= 0.5,
    headItalic: out[26] >= 0.55,
    shadowEnabled: out[27] >= 0.25,
    shadowBlur: Math.round(out[28] * 24),
    shadowR: Math.round(out[29] * 255),
    shadowG: Math.round(out[30] * 255),
    shadowB: Math.round(out[31] * 255),
    strokeEnabled: out[32] >= 0.55,
    strokeWidth: Number((1 + clamp(out[33]) * 4).toFixed(1)),
    strokeHex: rgbToHex(out[34] * 255, out[35] * 255, out[36] * 255),
    subX: Number(clamp(out[37] * 100, 6, 94).toFixed(1)),
    subY: Number(clamp(out[38] * 100, 6, 94).toFixed(1)),
    subAlign,
    subWidthRatio: Number((0.2 + clamp(out[42]) * 0.72).toFixed(2)),
    subSize: Math.round(11 + clamp(out[43]) * 17),
    subLineHeight: Number((0.95 + clamp(out[44]) * 0.85).toFixed(2)),
    subHex: rgbToHex(out[45] * 255, out[46] * 255, out[47] * 255),
    subCardBg: out[48] >= 0.55,
    subFontStyle: {
      weight: out[49],
      widthRatio: out[50],
      slant: out[51],
      complexity: out[52]
    },
    subBold: out[53] >= 0.5,
    subItalic: out[54] >= 0.55,
    bgVignette: Number(out[55].toFixed(2))
  };
}

function compileActorModel(tf, model, lr = 0.003) {
  const weightVec = tf.tensor1d(LOSS_WEIGHTS);
  const weightedLoss = (yTrue, yPred) => yPred.sub(yTrue).square().mul(weightVec).sum(-1).mean();
  model.compile({
    optimizer: tf.train.adam(lr),
    loss: weightedLoss
  });
}

function createFreshActorModel(tf) {
  const inX = tf.input({ shape: [INPUT_DIM], name: 'x_input' });
  const h1 = tf.layers
    .dense({
      units: 48,
      activation: 'elu',
      kernelRegularizer: tf.regularizers.l2({ l2: 3e-4 })
    })
    .apply(inX);
  const d1 = tf.layers.dropout({ rate: 0.12 }).apply(h1);
  const h2 = tf.layers
    .dense({
      units: 56,
      activation: 'elu',
      kernelRegularizer: tf.regularizers.l2({ l2: 2e-4 })
    })
    .apply(d1);
  const out = tf.layers.dense({ units: OUTPUT_DIM, activation: 'sigmoid' }).apply(h2);

  const model = tf.model({ inputs: inX, outputs: out });
  compileActorModel(tf, model);
  return model;
}

function createFreshCriticModel(tf) {
  const inX = tf.input({ shape: [INPUT_DIM], name: 'c_x_input' });
  const inDesign = tf.input({ shape: [OUTPUT_DIM], name: 'c_design_input' });

  const xH = tf.layers
    .dense({
      units: 32,
      activation: 'elu',
      kernelRegularizer: tf.regularizers.l2({ l2: 3e-4 })
    })
    .apply(inX);
  const dH = tf.layers
    .dense({
      units: 32,
      activation: 'elu',
      kernelRegularizer: tf.regularizers.l2({ l2: 3e-4 })
    })
    .apply(inDesign);

  const merged = tf.layers.concatenate().apply([xH, dH]);
  const hidden = tf.layers
    .dense({
      units: 24,
      activation: 'elu',
      kernelRegularizer: tf.regularizers.l2({ l2: 3e-4 })
    })
    .apply(merged);
  const drop = tf.layers.dropout({ rate: 0.12 }).apply(hidden);
  const score = tf.layers.dense({ units: 1, activation: 'sigmoid' }).apply(drop);

  const model = tf.model({ inputs: [inX, inDesign], outputs: score });
  model.compile({
    optimizer: tf.train.adam(0.003),
    loss: 'binaryCrossentropy'
  });
  return model;
}

function augmentMirrorSample(s) {
  const mx = [...s.x];
  for (let gy = 0; gy < 4; gy++) {
    for (let gx = 0; gx < 4; gx++) {
      const srcBase = (gy * 4 + (3 - gx)) * 6;
      const dstBase = (gy * 4 + gx) * 6;
      for (let k = 0; k < 6; k++) mx[dstBase + k] = s.x[srcBase + k];
    }
  }
  mx[SPATIAL_DIM + 12] = Number((1 - (mx[SPATIAL_DIM + 12] ?? 0.5)).toFixed(3));
  const my = [...s.y];
  my[0] = Number(clamp(1 - (my[0] ?? 0.5), 0.06, 0.94).toFixed(3));
  const hl = my[2];
  my[2] = my[4];
  my[4] = hl;
  my[37] = Number(clamp(1 - (my[37] ?? 0.5), 0.06, 0.94).toFixed(3));
  const sl = my[39];
  my[39] = my[41];
  my[41] = sl;
  return { ...s, x: mx, y: my };
}

async function trainActorOnSamples(tf, model, customSamples = []) {
  const valid = customSamples.filter(
    (s) =>
      Array.isArray(s?.x) &&
      s.x.length === INPUT_DIM &&
      Array.isArray(s?.y) &&
      s.y.length === OUTPUT_DIM
  );
  if (!valid.length) return 0;

  const trainSet = valid.length <= 45 ? [...valid, ...valid.map(augmentMirrorSample)] : valid;
  const epochs = valid.length <= 35
    ? Math.min(170, Math.max(85, 180 - valid.length * 2))
    : Math.min(110, Math.max(60, 120 - valid.length));
  const xs = tf.tensor2d(trainSet.map((d) => d.x), [trainSet.length, INPUT_DIM]);
  const ys = tf.tensor2d(trainSet.map((d) => d.y), [trainSet.length, OUTPUT_DIM]);

  let finalLoss = 0;
  try {
    compileActorModel(tf, model, valid.length > 35 ? 0.0022 : 0.003);
    const hist = await model.fit(xs, ys, {
      epochs,
      batchSize: Math.min(8, valid.length),
      shuffle: true,
      verbose: 0
    });
    const losses = hist?.history?.loss;
    if (Array.isArray(losses) && losses.length) {
      finalLoss = losses[losses.length - 1] / OUTPUT_DIM;
    }
  } finally {
    xs.dispose();
    ys.dispose();
  }
  return finalLoss;
}

async function trainCriticOnSamples(tf, model, criticSamples = []) {
  const valid = criticSamples.filter(
    (s) =>
      Array.isArray(s?.x) &&
      s.x.length === INPUT_DIM &&
      Array.isArray(s?.y) &&
      s.y.length === OUTPUT_DIM &&
      typeof s?.score === 'number'
  );
  if (valid.length < 2) return 0;

  const trainSet = valid.length <= 45 ? [...valid, ...valid.map(augmentMirrorSample)] : valid;
  const epochs = Math.min(55, Math.max(22, 60 - Math.floor(valid.length / 2)));
  const xs = tf.tensor2d(trainSet.map((d) => d.x), [trainSet.length, INPUT_DIM]);
  const des = tf.tensor2d(trainSet.map((d) => d.y), [trainSet.length, OUTPUT_DIM]);
  const ys = tf.tensor2d(trainSet.map((d) => [d.score]), [trainSet.length, 1]);

  let finalLoss = 0;
  try {
    const hist = await model.fit([xs, des], ys, {
      epochs,
      batchSize: Math.min(10, valid.length),
      shuffle: true,
      verbose: 0
    });
    const losses = hist?.history?.loss;
    if (Array.isArray(losses) && losses.length) {
      finalLoss = losses[losses.length - 1];
    }
  } finally {
    xs.dispose();
    des.dispose();
    ys.dispose();
  }
  return finalLoss;
}

async function ensureActorModel() {
  if (cachedActor) return cachedActor;
  if (actorPromise) return actorPromise;

  actorPromise = (async () => {
    const tf = await getTf();
    const custom = loadCustomSamples();
    let model = null;

    if (custom.length > 0) {
      try {
        model = await tf.loadLayersModel(IDB_ACTOR_URL);
        compileActorModel(tf, model);
      } catch {
        model = createFreshActorModel(tf);
        await trainActorOnSamples(tf, model, custom);
        try {
          await model.save(IDB_ACTOR_URL);
        } catch {}
      }
    } else {
      model = createFreshActorModel(tf);
    }

    cachedActor = model;
    return model;
  })();

  return actorPromise;
}

async function ensureCriticModel() {
  if (cachedCritic) return cachedCritic;
  if (criticPromise) return criticPromise;

  criticPromise = (async () => {
    const tf = await getTf();
    const samples = loadCriticSamples();
    let model = null;

    if (samples.length >= 2) {
      try {
        model = await tf.loadLayersModel(IDB_CRITIC_URL);
        model.compile({ optimizer: tf.train.adam(0.003), loss: 'binaryCrossentropy' });
      } catch {
        model = createFreshCriticModel(tf);
        await trainCriticOnSamples(tf, model, samples);
        try {
          await model.save(IDB_CRITIC_URL);
        } catch {}
      }
    } else {
      model = createFreshCriticModel(tf);
    }

    cachedCritic = model;
    return model;
  })();

  return criticPromise;
}

function scoreCandidatesWithOwnerCritic(tf, criticModel, xVec, candidates) {
  return tf.tidy(() => {
    const n = candidates.length;
    const xBatch = tf.tensor2d(new Array(n).fill(xVec), [n, INPUT_DIM]);
    const desBatch = tf.tensor2d(candidates, [n, OUTPUT_DIM]);
    const scores = criticModel.predict([xBatch, desBatch]);
    return Array.from(scores.dataSync());
  });
}

async function computeBlendedTasteScores(tf, xVec, candidates, { includeUserTaste = true } = {}) {
  let ownerScores = null;
  if (hasActiveCritic()) {
    const critic = await ensureCriticModel();
    ownerScores = scoreCandidatesWithOwnerCritic(tf, critic, xVec, candidates);
  }

  let userScores = null;
  if (includeUserTaste) {
    userScores = await scoreCandidatesWithUserTaste(xVec, candidates);
  }

  if (!ownerScores && !userScores) return null;

  return candidates.map((_, i) => {
    if (ownerScores && userScores) {
      return ownerScores[i] * 0.42 + userScores[i] * 0.58;
    }
    return userScores ? userScores[i] : ownerScores[i];
  });
}

function blendActorWithCluster(nnOut, cluster) {
  if (!cluster) return nnOut;
  const n = cluster.sampleCount;
  const cOut = cluster.clusterOut;

  const geomNnW = clamp(0.28 + n / 75, 0.28, 0.78);
  const styleNnW = clamp(0.22 + n / 90, 0.22, 0.72);

  return nnOut.map((v, idx) => {
    const isAlign = (idx >= 2 && idx <= 4) || (idx >= 39 && idx <= 41);
    const isColorOrFont = (idx >= 9 && idx <= 26) || (idx >= 45 && idx <= 54);
    const w = isAlign ? 0.2 : isColorOrFont ? styleNnW : geomNnW;
    return clamp(v * w + cOut[idx] * (1 - w), 0.02, 0.98);
  });
}

export async function predictDesignWithNN({ vision, layers, includeUserTaste = true }) {
  try {
    const customSamples = loadCustomSamples();
    const hasSub = layers.filter((l) => l.visible !== false && l.type === 'text').length >= 2;
    const xVec = await extractFeatureVectorForDesign({ vision, layers });

    if (!customSamples.length) {
      const fallbacks = buildUntrainedFallbacks(vision, layers);
      const tf = includeUserTaste ? await getTf() : null;
      const userScores = tf
        ? await computeBlendedTasteScores(tf, xVec, fallbacks, { includeUserTaste })
        : null;

      let bestIdx = 0;
      let bestScore = -Infinity;
      for (let i = 0; i < fallbacks.length; i++) {
        const phys = scoreUntrainedPhysics(fallbacks[i], vision, hasSub);
        const u = userScores ? userScores[i] : 0.5;
        const s = phys * 0.65 + u * 0.55;
        if (s > bestScore) {
          bestScore = s;
          bestIdx = i;
        }
      }
      return decodePredictionVector(fallbacks[bestIdx], Number(clamp(bestScore, 0.45, 0.97).toFixed(2)), false);
    }

    const tf = await getTf();
    const actor = await ensureActorModel();

    const nnOut = tf.tidy(() => {
      const inp = tf.tensor2d([xVec], [1, INPUT_DIM]);
      const pred = actor.predict(inp);
      return Array.from(pred.dataSync());
    });

    const cluster = computeClusterAttention(xVec, customSamples);
    const primaryOut = enforceDesignPhysics(blendActorWithCluster(nnOut, cluster), vision, true);

    const candidates = [primaryOut];
    if (cluster?.rankedPrototypes?.length) {
      for (const proto of cluster.rankedPrototypes.slice(0, 4)) {
        candidates.push(enforceDesignPhysics(proto, vision, true));
      }
    }

    const blendedScores = await computeBlendedTasteScores(tf, xVec, candidates, {
      includeUserTaste
    });

    let bestIdx = 0;
    let bestScore = -Infinity;
    for (let i = 0; i < candidates.length; i++) {
      const safety = scoreTrainedSafety(candidates[i], hasSub);
      const taste = blendedScores ? blendedScores[i] : 0.65;
      const nnBonus = i === 0 ? 0.14 : 0;
      const total = taste * 0.88 + safety * 0.22 + nnBonus;
      if (total > bestScore) {
        bestScore = total;
        bestIdx = i;
      }
    }

    const displayScore = blendedScores ? blendedScores[bestIdx] : clamp(bestScore, 0.5, 0.98);
    return decodePredictionVector(candidates[bestIdx], Number(displayScore.toFixed(3)), true);
  } catch {
    return null;
  }
}

export async function generateExploratoryPrediction({
  vision,
  layers,
  rejectedVectors = [],
  includeUserTaste = true
}) {
  const customSamples = loadCustomSamples();
  const hasSub = layers.filter((l) => l.visible !== false && l.type === 'text').length >= 2;
  const xVec = await extractFeatureVectorForDesign({ vision, layers });
  const tf = await getTf();

  const isTrained = customSamples.length > 0;
  let candidates = [];

  if (isTrained) {
    const actor = await ensureActorModel();
    const nnOut = tf.tidy(() => {
      const inp = tf.tensor2d([xVec], [1, INPUT_DIM]);
      const pred = actor.predict(inp);
      return Array.from(pred.dataSync());
    });
    const cluster = computeClusterAttention(xVec, customSamples);
    const primaryOut = enforceDesignPhysics(blendActorWithCluster(nnOut, cluster), vision, true);
    const protos = (cluster?.rankedPrototypes || []).map((p) => enforceDesignPhysics(p, vision, true));

    candidates.push(primaryOut, ...protos);
    candidates.push(...buildLearnedExplorations(primaryOut, protos, vision, 10));
  } else {
    candidates = buildUntrainedFallbacks(vision, layers);
    for (let t = 0; t < 4; t++) {
      const src = candidates[t % candidates.length];
      const vec = [...src];
      vec[0] = clamp(src[0] + (Math.random() - 0.5) * 0.24, 0.15, 0.85);
      vec[1] = clamp(src[1] + (Math.random() - 0.5) * 0.3, 0.14, 0.86);
      candidates.push(enforceDesignPhysics(vec, vision, false));
    }
  }

  const tasteScores = await computeBlendedTasteScores(tf, xVec, candidates, {
    includeUserTaste
  });

  let bestIdx = 0;
  let bestScore = -Infinity;

  for (let i = 0; i < candidates.length; i++) {
    const vec = candidates[i];
    let minDist = 1.5;
    if (rejectedVectors.length > 0) {
      minDist = Infinity;
      for (const rejItem of rejectedVectors.slice(-14)) {
        const rej = Array.isArray(rejItem) ? rejItem : rejItem?.rawVector;
        if (!Array.isArray(rej) || rej.length !== vec.length) continue;
        let d = 0;
        for (let k = 0; k < vec.length; k++) {
          const diff = vec[k] - rej[k];
          d += diff * diff;
        }
        if (d < minDist) minDist = d;
      }
      if (!Number.isFinite(minDist)) minDist = 1.5;
    }

    const baseCheck = isTrained
      ? scoreTrainedSafety(vec, hasSub)
      : scoreUntrainedPhysics(vec, vision, hasSub);
    const tScore = tasteScores ? tasteScores[i] : 0.58;
    const novelty = Math.min(2.2, minDist);
    const jitter = Math.random() * 0.06;
    const combined = (tasteScores ? tScore * 1.45 : 0) + baseCheck * 0.45 + novelty * 1.0 + jitter;
    if (combined > bestScore) {
      bestScore = combined;
      bestIdx = i;
    }
  }

  const finalScore = tasteScores
    ? Number(tasteScores[bestIdx].toFixed(3))
    : Number(clamp(0.65 + (isTrained ? scoreTrainedSafety(candidates[bestIdx], hasSub) : scoreUntrainedPhysics(candidates[bestIdx], vision, hasSub)) * 0.25, 0.5, 0.96).toFixed(2));

  return decodePredictionVector(candidates[bestIdx], finalScore, isTrained);
}

async function retrainOwnerModels(tf, custom, criticSamples) {
  const actor = createFreshActorModel(tf);
  let loss = 0;
  if (custom.length > 0) {
    loss = await trainActorOnSamples(tf, actor, custom);
    try {
      await actor.save(IDB_ACTOR_URL);
    } catch {}
  } else {
    try {
      await tf.io.removeModel(IDB_ACTOR_URL);
    } catch {}
  }
  cachedActor = actor;
  actorPromise = Promise.resolve(actor);

  const critic = createFreshCriticModel(tf);
  if (criticSamples.length >= 2) {
    await trainCriticOnSamples(tf, critic, criticSamples);
    try {
      await critic.save(IDB_CRITIC_URL);
    } catch {}
  } else {
    try {
      await tf.io.removeModel(IDB_CRITIC_URL);
    } catch {}
  }
  cachedCritic = critic;
  criticPromise = Promise.resolve(critic);

  return Number(loss.toFixed(4));
}

export async function trainNeuralWithCurrentDesign({ vision, layers, bgConfig }) {
  const tf = await getTf();
  const fontDnaMap = await getFontDnaCatalog();

  const x = await extractFeatureVectorForDesign({ vision, layers });
  const y = extractTargetLabelsFromDesign({ vision, layers, fontDnaMap, bgConfig });
  if (!y) {
    throw new Error('Add at least one text layer to train');
  }

  const now = Date.now();
  const custom = loadCustomSamples();
  custom.push({ x, y, at: now });
  saveCustomSamples(custom);

  const criticSamples = loadCriticSamples();
  criticSamples.push({ x, y, score: 1, at: now });
  saveCriticSamples(criticSamples);
  markLocalTrainingEdited(now);

  let loss = 0;
  if (custom.length <= 35) {
    loss = await retrainOwnerModels(tf, custom, criticSamples);
  } else {
    const actor = await ensureActorModel();
    const critic = await ensureCriticModel();
    loss = Number((await trainActorOnSamples(tf, actor, custom)).toFixed(4));
    try {
      await actor.save(IDB_ACTOR_URL);
    } catch {}
    if (criticSamples.length >= 2) {
      await trainCriticOnSamples(tf, critic, criticSamples);
      try {
        await critic.save(IDB_CRITIC_URL);
      } catch {}
    }
  }

  return {
    totalTrained: custom.length,
    loss,
    criticStats: getCriticStats()
  };
}

export async function rejectDesignForCritic({ vision, layers, rawVector }) {
  if (!Array.isArray(rawVector) || rawVector.length !== OUTPUT_DIM) {
    return getCriticStats();
  }
  const tf = await getTf();
  const critic = await ensureCriticModel();
  const x = await extractFeatureVectorForDesign({ vision, layers });

  const now = Date.now();
  const criticSamples = loadCriticSamples();
  criticSamples.push({ x, y: rawVector, score: 0, at: now });
  saveCriticSamples(criticSamples);
  markLocalTrainingEdited(now);

  if (criticSamples.length >= 2) {
    await trainCriticOnSamples(tf, critic, criticSamples);
    try {
      await critic.save(IDB_CRITIC_URL);
    } catch {}
  }

  return getCriticStats();
}

export async function undoLastNeuralSample() {
  const tf = await getTf();
  const custom = loadCustomSamples();
  if (!custom.length) {
    return { totalTrained: 0, loss: 0 };
  }
  const removed = custom.pop();
  saveCustomSamples(custom);

  const criticSamples = loadCriticSamples();
  const matchIdx = criticSamples.findIndex((c) => c?.at && removed?.at && c.at === removed.at);
  if (matchIdx >= 0) {
    criticSamples.splice(matchIdx, 1);
  } else {
    for (let i = criticSamples.length - 1; i >= 0; i--) {
      if (criticSamples[i]?.score === 1) {
        criticSamples.splice(i, 1);
        break;
      }
    }
  }
  saveCriticSamples(criticSamples);
  markLocalTrainingEdited();

  const loss = await retrainOwnerModels(tf, custom, criticSamples);
  return {
    totalTrained: custom.length,
    loss
  };
}

export function getOwnerDatasetPayload() {
  return {
    version: 'v13-offline-actor-critic',
    updatedAt: Date.now(),
    samples: loadCustomSamples(),
    criticSamples: loadCriticSamples()
  };
}

export async function applyOwnerDatasetFromRemote(remoteData, { remoteUpdatedAt = null } = {}) {
  const list = Array.isArray(remoteData) ? remoteData : remoteData?.samples;
  if (!Array.isArray(list)) {
    throw new Error('Invalid AI dataset format');
  }

  const valid = list.filter(
    (s) =>
      Array.isArray(s?.x) &&
      s.x.length === INPUT_DIM &&
      Array.isArray(s?.y) &&
      s.y.length === OUTPUT_DIM
  );

  const rawCritic = Array.isArray(remoteData?.criticSamples) ? remoteData.criticSamples : [];
  const validCritic = rawCritic.filter(
    (s) =>
      Array.isArray(s?.x) &&
      s.x.length === INPUT_DIM &&
      Array.isArray(s?.y) &&
      s.y.length === OUTPUT_DIM &&
      typeof s?.score === 'number'
  );

  saveCustomSamples(valid);
  saveCriticSamples(validCritic);

  const syncTs = Number(remoteUpdatedAt || remoteData?.updatedAt || Date.now());
  markRemoteSyncedAt(syncTs);

  const tf = await getTf();
  const loss = await retrainOwnerModels(tf, valid, validCritic);

  return {
    totalTrained: valid.length,
    loss,
    criticStats: getCriticStats()
  };
}

export function listOwnerSamplesSummary() {
  const samples = loadCustomSamples();
  return samples.map((s, idx) => {
    const y = s.y || [];
    const hx = Math.round((y[0] ?? 0.5) * 100);
    const hy = Math.round((y[1] ?? 0.5) * 100);
    const hAlign = decodeAlignOneHot(y[2] ?? 0, y[3] ?? 1, y[4] ?? 0);
    return {
      index: idx,
      at: s.at || 0,
      summary: `#${idx + 1} • (${hx}%, ${hy}%) • ${hAlign}`
    };
  });
}

export async function deleteOwnerSampleAt(index) {
  const custom = loadCustomSamples();
  if (index < 0 || index >= custom.length) {
    return { totalTrained: custom.length, loss: 0 };
  }
  const [removed] = custom.splice(index, 1);
  saveCustomSamples(custom);

  const criticSamples = loadCriticSamples();
  if (removed?.at) {
    const cIdx = criticSamples.findIndex((c) => c?.at === removed.at);
    if (cIdx >= 0) criticSamples.splice(cIdx, 1);
  }
  saveCriticSamples(criticSamples);
  markLocalTrainingEdited();

  const tf = await getTf();
  const loss = await retrainOwnerModels(tf, custom, criticSamples);
  return {
    totalTrained: custom.length,
    loss,
    criticStats: getCriticStats()
  };
}

export function exportTrainingDatasetJson() {
  const payload = getOwnerDatasetPayload();
  const content = JSON.stringify(payload, null, 2);
  const blob = new Blob([content], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'adnans_owner_ai_v13.json';
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1200);
  return payload.samples.length;
}

export async function importTrainingDatasetJson(fileText) {
  const parsed = JSON.parse(fileText);
  const res = await applyOwnerDatasetFromRemote(parsed);
  markLocalTrainingEdited();
  return res;
}

export async function resetNeuralTraining() {
  const tf = await getTf();
  try {
    localStorage.removeItem(CUSTOM_SAMPLES_KEY);
    localStorage.removeItem(CUSTOM_CRITIC_KEY);
    localStorage.removeItem(REMOTE_SYNC_AT_KEY);
  } catch {}
  markLocalTrainingEdited();
  try {
    await tf.io.removeModel(IDB_ACTOR_URL);
  } catch {}
  try {
    await tf.io.removeModel(IDB_CRITIC_URL);
  } catch {}

  const actor = createFreshActorModel(tf);
  cachedActor = actor;
  actorPromise = Promise.resolve(actor);

  const critic = createFreshCriticModel(tf);
  cachedCritic = critic;
  criticPromise = Promise.resolve(critic);
  return true;
}
