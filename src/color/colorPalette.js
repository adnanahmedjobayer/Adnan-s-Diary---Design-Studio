const SOLIDS_KEY = 'adnans_global_solids_v1';
const GRADIENTS_KEY = 'adnans_global_gradients_v1';
const PALETTE_EVENT = 'adnans-palette-updated';

let canvasSamplerFn = null;

export function registerCanvasSampler(fn) {
  canvasSamplerFn = fn;
}

export async function sampleCurrentCanvas() {
  if (!canvasSamplerFn) return null;
  return await canvasSamplerFn();
}

export function normalizeHex(input = '') {
  const clean = String(input).trim().replace(/^#/, '');
  if (/^[0-9a-fA-F]{6}$/.test(clean) || /^[0-9a-fA-F]{8}$/.test(clean)) {
    return `#${clean.toLowerCase()}`;
  }
  if (/^[0-9a-fA-F]{3}$/.test(clean) || /^[0-9a-fA-F]{4}$/.test(clean)) {
    return (
      '#' +
      clean
        .split('')
        .map((c) => c + c)
        .join('')
        .toLowerCase()
    );
  }
  return null;
}

export function hslToRgb(h, s, l) {
  const hn = (((h % 360) + 360) % 360) / 360;
  const sn = Math.max(0, Math.min(100, s)) / 100;
  const ln = Math.max(0, Math.min(100, l)) / 100;
  if (sn === 0) {
    const v = Math.round(ln * 255);
    return { r: v, g: v, b: v };
  }
  const hue2rgb = (p, q, t) => {
    let tt = t;
    if (tt < 0) tt += 1;
    if (tt > 1) tt -= 1;
    if (tt < 1 / 6) return p + (q - p) * 6 * tt;
    if (tt < 1 / 2) return q;
    if (tt < 2 / 3) return p + (q - p) * (2 / 3 - tt) * 6;
    return p;
  };
  const q = ln < 0.5 ? ln * (1 + sn) : ln + sn - ln * sn;
  const p = 2 * ln - q;
  return {
    r: Math.round(hue2rgb(p, q, hn + 1 / 3) * 255),
    g: Math.round(hue2rgb(p, q, hn) * 255),
    b: Math.round(hue2rgb(p, q, hn - 1 / 3) * 255)
  };
}

export function rgbToHsl(r, g, b) {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  let h = 0;
  let s = 0;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    if (max === rn) h = (gn - bn) / d + (gn < bn ? 6 : 0);
    else if (max === gn) h = (bn - rn) / d + 2;
    else h = (rn - gn) / d + 4;
    h /= 6;
  }
  return {
    h: Math.round(h * 360),
    s: Math.round(s * 100),
    l: Math.round(l * 100)
  };
}

export function rgbToHsv(r, g, b) {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const d = max - min;
  let h = 0;
  if (d !== 0) {
    if (max === rn) h = ((gn - bn) / d) % 6;
    else if (max === gn) h = (bn - rn) / d + 2;
    else h = (rn - gn) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  const s = max === 0 ? 0 : (d / max) * 100;
  const v = max * 100;
  return { h, s, v };
}

export function hsvToRgb(h, s, v) {
  const hn = ((h % 360) + 360) % 360;
  const sn = Math.max(0, Math.min(100, s)) / 100;
  const vn = Math.max(0, Math.min(100, v)) / 100;
  const c = vn * sn;
  const x = c * (1 - Math.abs(((hn / 60) % 2) - 1));
  const m = vn - c;
  let rp = 0;
  let gp = 0;
  let bp = 0;
  if (hn < 60) { rp = c; gp = x; }
  else if (hn < 120) { rp = x; gp = c; }
  else if (hn < 180) { gp = c; bp = x; }
  else if (hn < 240) { gp = x; bp = c; }
  else if (hn < 300) { rp = x; bp = c; }
  else { rp = c; bp = x; }
  return {
    r: Math.round((rp + m) * 255),
    g: Math.round((gp + m) * 255),
    b: Math.round((bp + m) * 255)
  };
}

export function parseAnyColor(input = '') {
  const raw = String(input).trim();
  if (!raw) return null;
  if (raw.toLowerCase() === 'transparent') {
    return { r: 0, g: 0, b: 0, a: 0 };
  }

  const hex = normalizeHex(raw);
  if (hex) {
    const clean = hex.slice(1);
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    const a = clean.length === 8 ? parseInt(clean.slice(6, 8), 16) / 255 : 1;
    return { r, g, b, a: Number(a.toFixed(3)) };
  }

  const rgbMatch = raw.match(
    /^rgba?\(\s*([0-9.]+)\s*[,\s]\s*([0-9.]+)\s*[,\s]\s*([0-9.]+)(?:\s*[,/]\s*([0-9.]+%?))?\s*\)$/i
  );
  if (rgbMatch) {
    const r = Math.max(0, Math.min(255, Math.round(Number(rgbMatch[1]))));
    const g = Math.max(0, Math.min(255, Math.round(Number(rgbMatch[2]))));
    const b = Math.max(0, Math.min(255, Math.round(Number(rgbMatch[3]))));
    let a = 1;
    if (rgbMatch[4] !== undefined) {
      const av = rgbMatch[4];
      a = av.endsWith('%') ? parseFloat(av) / 100 : parseFloat(av);
    }
    return { r, g, b, a: Math.max(0, Math.min(1, Number.isFinite(a) ? a : 1)) };
  }

  const hslMatch = raw.match(
    /^hsla?\(\s*([0-9.-]+)(?:deg)?\s*[,\s]\s*([0-9.]+)%?\s*[,\s]\s*([0-9.]+)%?(?:\s*[,/]\s*([0-9.]+%?))?\s*\)$/i
  );
  if (hslMatch) {
    const { r, g, b } = hslToRgb(Number(hslMatch[1]), Number(hslMatch[2]), Number(hslMatch[3]));
    let a = 1;
    if (hslMatch[4] !== undefined) {
      const av = hslMatch[4];
      a = av.endsWith('%') ? parseFloat(av) / 100 : parseFloat(av);
    }
    return { r, g, b, a: Math.max(0, Math.min(1, Number.isFinite(a) ? a : 1)) };
  }

  return null;
}

export function formatHex6(r, g, b) {
  return (
    '#' +
    [r, g, b]
      .map((n) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0'))
      .join('')
  );
}

export function formatHex8(r, g, b, a = 1) {
  const alphaByte = Math.max(0, Math.min(255, Math.round(a * 255)));
  return (
    formatHex6(r, g, b) +
    alphaByte.toString(16).padStart(2, '0')
  ).toUpperCase();
}

export function formatColorOutput(r, g, b, a = 1) {
  const cr = Math.max(0, Math.min(255, Math.round(r)));
  const cg = Math.max(0, Math.min(255, Math.round(g)));
  const cb = Math.max(0, Math.min(255, Math.round(b)));
  const ca = Math.max(0, Math.min(1, a));
  if (ca >= 0.995) {
    return formatHex6(cr, cg, cb);
  }
  return `rgba(${cr}, ${cg}, ${cb}, ${Number(ca.toFixed(2))})`;
}

export function splitSvgStopColor(colorStr = '#ffffff') {
  const p = parseAnyColor(colorStr);
  if (!p) return { color: colorStr || '#ffffff', opacity: 1 };
  return {
    color: formatHex6(p.r, p.g, p.b),
    opacity: Number(Math.max(0, Math.min(1, p.a)).toFixed(3))
  };
}

export function getColorHarmonies(h, s, v) {
  const shades = [
    { h, s: Math.max(8, s * 0.35), v: 98 },
    { h, s: Math.max(15, s * 0.65), v: Math.min(100, v + 18) },
    { h, s, v },
    { h, s: Math.min(100, s * 1.1), v: Math.max(18, v * 0.72) },
    { h, s: Math.min(100, s * 1.15), v: Math.max(10, v * 0.42) }
  ];
  const harmonies = [
    { h: (h + 180) % 360, s: Math.max(40, s), v: Math.max(45, v) },
    { h: (h + 30) % 360, s: Math.max(35, s), v: Math.max(45, v) },
    { h: (h + 330) % 360, s: Math.max(35, s), v: Math.max(45, v) }
  ];
  const seen = new Set();
  const out = [];
  for (const item of [...shades, ...harmonies]) {
    const rgb = hsvToRgb(item.h, item.s, item.v);
    const hex = formatHex6(rgb.r, rgb.g, rgb.b);
    if (!seen.has(hex)) {
      seen.add(hex);
      out.push({ hex, ...item });
    }
  }
  return out;
}

export const DEFAULT_SOLIDS = [
  '#f8fafc', '#FFBF00', '#cbd5e1', '#94a3b8', '#1e293b', '#0f172a',
  '#fda4af', '#f43f5e', '#fde047', '#f59e0b', '#38bdf8',
  '#3b82f6', '#c4b5fd', '#86efac', '#fdba74'
];

export const DEFAULT_GRADIENTS = [
  {
    id: 'dg-rose',
    label: 'Rose',
    type: 'linear',
    angle: 135,
    stops: [{ color: '#fda4af', pos: 0 }, { color: '#c084fc', pos: 100 }]
  },
  {
    id: 'dg-ocean',
    label: 'Ocean',
    type: 'linear',
    angle: 135,
    stops: [{ color: '#38bdf8', pos: 0 }, { color: '#1d4ed8', pos: 100 }]
  },
  {
    id: 'dg-sunset',
    label: 'Sunset',
    type: 'linear',
    angle: 135,
    stops: [{ color: '#fde047', pos: 0 }, { color: '#f43f5e', pos: 100 }]
  },
  {
    id: 'dg-gold',
    label: 'Gold',
    type: 'linear',
    angle: 180,
    stops: [{ color: '#fef08a', pos: 0 }, { color: '#ca8a04', pos: 100 }]
  },
  {
    id: 'dg-midnight',
    label: 'Midnight',
    type: 'radial',
    cx: 50,
    cy: 50,
    stops: [{ color: '#1e1b4b', pos: 0 }, { color: '#090d16', pos: 100 }]
  },
  {
    id: 'dg-emerald',
    label: 'Emerald',
    type: 'linear',
    angle: 135,
    stops: [{ color: '#6ee7b7', pos: 0 }, { color: '#047857', pos: 100 }]
  },
  {
    id: 'dg-royal',
    label: 'Royal',
    type: 'linear',
    angle: 135,
    stops: [{ color: '#a855f7', pos: 0 }, { color: '#3b82f6', pos: 100 }]
  },
  {
    id: 'dg-fire',
    label: 'Fire',
    type: 'linear',
    angle: 180,
    stops: [{ color: '#fb923c', pos: 0 }, { color: '#be123c', pos: 100 }]
  },
  {
    id: 'dg-ice',
    label: 'Ice',
    type: 'radial',
    cx: 50,
    cy: 50,
    stops: [{ color: '#ffffff', pos: 0 }, { color: '#38bdf8', pos: 100 }]
  },
  {
    id: 'dg-fade',
    label: 'Glass Fade',
    type: 'linear',
    angle: 180,
    stops: [{ color: '#0f172a', pos: 0 }, { color: 'rgba(15, 23, 42, 0)', pos: 100 }]
  }
];

export function gradientToCss(grad) {
  if (!grad) return 'linear-gradient(135deg, #fda4af 0%, #38bdf8 100%)';
  if (typeof grad === 'string') return grad;
  const stops =
    Array.isArray(grad.stops) && grad.stops.length >= 2
      ? grad.stops
      : [
          { color: grad.color1 || '#fda4af', pos: 0 },
          { color: grad.color2 || '#38bdf8', pos: 100 }
        ];
  const stopStr = stops
    .map((s, idx) => `${s.color} ${s.pos ?? Math.round((idx / (stops.length - 1)) * 100)}%`)
    .join(', ');

  if (grad.type === 'radial') {
    const cx = grad.cx ?? 50;
    const cy = grad.cy ?? 50;
    return `radial-gradient(circle at ${cx}% ${cy}%, ${stopStr})`;
  }
  const ang = grad.angle ?? 135;
  return `linear-gradient(${ang}deg, ${stopStr})`;
}

function splitTopLevelArgs(inner) {
  const parts = [];
  let cur = '';
  let depth = 0;
  for (let i = 0; i < inner.length; i++) {
    const ch = inner[i];
    if (ch === '(') depth += 1;
    else if (ch === ')') depth = Math.max(0, depth - 1);
    if (ch === ',' && depth === 0) {
      parts.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  if (cur.trim()) parts.push(cur.trim());
  return parts;
}

const gradParseCache = new Map();

export function parseGradientCss(cssStr = '') {
  if (typeof cssStr !== 'string') return null;
  if (gradParseCache.has(cssStr)) return gradParseCache.get(cssStr);
  if (typeof cssStr !== 'string') return null;
  const isRadial = cssStr.includes('radial-gradient');
  const isLinear = cssStr.includes('linear-gradient');
  if (!isRadial && !isLinear) return null;

  const startIdx = cssStr.indexOf('(');
  const endIdx = cssStr.lastIndexOf(')');
  if (startIdx === -1 || endIdx <= startIdx) return null;

  const args = splitTopLevelArgs(cssStr.slice(startIdx + 1, endIdx));
  if (!args.length) return null;

  let angle = 180;
  let cx = 50;
  let cy = 50;
  let stopStartIdx = 0;

  const first = args[0];
  const isColorStart =
    first.startsWith('#') ||
    first.startsWith('rgb') ||
    first.startsWith('hsl') ||
    /^transparent\b/i.test(first);

  if (isRadial) {
    if (!isColorStart) {
      const atMatch = first.match(/at\s+(-?\d+(?:\.\d+)?)%\s+(-?\d+(?:\.\d+)?)%/i);
      if (atMatch) {
        cx = parseFloat(atMatch[1]);
        cy = parseFloat(atMatch[2]);
      }
      stopStartIdx = 1;
    }
  } else if (!isColorStart) {
    const angleMatch = first.match(/(-?\d+(?:\.\d+)?)deg/i);
    if (angleMatch) angle = parseFloat(angleMatch[1]);
    stopStartIdx = 1;
  }

  const rawStops = args.slice(stopStartIdx);
  if (rawStops.length < 2) return null;

  const stops = rawStops.map((item, idx) => {
    const colMatch = item.match(/#[0-9a-fA-F]{3,8}|rgba?\([^)]+\)|hsla?\([^)]+\)|\btransparent\b/i);
    const posMatch = item.match(/(-?\d+(?:\.\d+)?)%\s*$/);
    const rawCol = colMatch ? colMatch[0] : '#ffffff';
    return {
      color: rawCol.toLowerCase() === 'transparent' ? 'rgba(0, 0, 0, 0)' : rawCol,
      pos: posMatch ? parseFloat(posMatch[1]) : Math.round((idx / (rawStops.length - 1)) * 100)
    };
  });

  const parsedResult = {
    type: isRadial ? 'radial' : 'linear',
    angle,
    cx,
    cy,
    stops
  };
  if (gradParseCache.size >= 24) {
    gradParseCache.delete(gradParseCache.keys().next().value);
  }
  gradParseCache.set(cssStr, parsedResult);
  return parsedResult;
}

export function hasBgTransparency(value = '') {
  if (!value || typeof value !== 'string') return false;
  const parsedGrad = parseGradientCss(value);
  if (parsedGrad) {
    return parsedGrad.stops.some((st) => (parseAnyColor(st.color)?.a ?? 1) < 0.99);
  }
  const parsedCol = parseAnyColor(value);
  return parsedCol ? parsedCol.a < 0.99 : false;
}


function notifyPaletteChange() {
  window.dispatchEvent(new CustomEvent(PALETTE_EVENT));
}

export function subscribePalette(cb) {
  window.addEventListener(PALETTE_EVENT, cb);
  return () => window.removeEventListener(PALETTE_EVENT, cb);
}

export function getUserSolids() {
  try {
    const raw = localStorage.getItem(SOLIDS_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

export function saveUserSolid(inputColor) {
  const parsed = parseAnyColor(inputColor);
  const clean = parsed
    ? formatColorOutput(parsed.r, parsed.g, parsed.b, parsed.a)
    : normalizeHex(inputColor) || String(inputColor || '').trim().toLowerCase();
  if (!clean) return;
  if (DEFAULT_SOLIDS.some((c) => c.toLowerCase() === clean.toLowerCase())) return;
  const list = getUserSolids().filter((c) => c.toLowerCase() !== clean.toLowerCase());
  const next = [clean, ...list].slice(0, 40);
  try {
    localStorage.setItem(SOLIDS_KEY, JSON.stringify(next));
  } catch {}
  notifyPaletteChange();
}

export function deleteUserSolid(hex) {
  const clean = String(hex || '').toLowerCase();
  const next = getUserSolids().filter((c) => c.toLowerCase() !== clean);
  try {
    localStorage.setItem(SOLIDS_KEY, JSON.stringify(next));
  } catch {}
  notifyPaletteChange();
}

export function getUserGradients() {
  try {
    const raw = localStorage.getItem(GRADIENTS_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

export function saveUserGradient(grad) {
  const type = grad.type === 'radial' ? 'radial' : 'linear';
  const stops =
    Array.isArray(grad.stops) && grad.stops.length >= 2
      ? grad.stops
      : [
          { color: grad.color1 || '#fda4af', pos: 0 },
          { color: grad.color2 || '#38bdf8', pos: 100 }
        ];
  const item = {
    id: grad.id || `ug-${Date.now()}`,
    type,
    angle: grad.angle ?? 135,
    cx: grad.cx ?? 50,
    cy: grad.cy ?? 50,
    stops,
    css: grad.css || undefined
  };
  const css = item.css || gradientToCss(item);
  const existing = getUserGradients().filter((g) => (g.css || gradientToCss(g)) !== css);
  const next = [item, ...existing].slice(0, 30);
  try {
    localStorage.setItem(GRADIENTS_KEY, JSON.stringify(next));
  } catch {}
  notifyPaletteChange();
  return { ...item, css };
}

export function deleteUserGradient(id) {
  const next = getUserGradients().filter((g) => g.id !== id);
  try {
    localStorage.setItem(GRADIENTS_KEY, JSON.stringify(next));
  } catch {}
  notifyPaletteChange();
}
