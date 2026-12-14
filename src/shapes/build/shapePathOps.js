import { parseGradientCss, splitSvgStopColor } from '../../color/colorPalette';
import {
  computeSmoothHandlesForNode,
  contoursToPath,
  evalCubicAt,
  getObjectContours,
  getObjectPathD,
  isZeroHandle,
  makeNode,
  normalizeObjectsToViewBox,
  pathDToContours,
  transformObject
} from './shapeVectorEngine';

const f = (n) => Number(n.toFixed(4));
const clamp = (v, min, max) => Math.max(min, Math.min(max, v));

function signedAreaNodes(pts) {
  let area = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    area += a.x * b.y - b.x * a.y;
  }
  return area * 0.5;
}

function flattenContour(contour, stepsPerCurve = 10) {
  const nodes = contour?.nodes || [];
  if (nodes.length === 0) return [];
  const closed = contour.closed !== false;
  const segCount = closed ? nodes.length : nodes.length - 1;
  const pts = [];

  for (let i = 0; i < segCount; i++) {
    const p1 = nodes[i], p2 = nodes[(i + 1) % nodes.length];
    if (i === 0) pts.push({ x: p1.x, y: p1.y });
    if (isZeroHandle(p1.outX, p1.outY) && isZeroHandle(p2.inX, p2.inY)) {
      if (i < segCount - 1 || !closed) pts.push({ x: p2.x, y: p2.y });
    } else {
      for (let s = 1; s < stepsPerCurve; s++) pts.push(evalCubicAt(p1, p2, s / stepsPerCurve));
      if (i < segCount - 1 || !closed) pts.push({ x: p2.x, y: p2.y });
    }
  }
  return pts;
}

function pointInPoly(pt, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].x, yi = poly[i].y, xj = poly[j].x, yj = poly[j].y;
    if (yi > pt.y !== yj > pt.y && pt.x < ((xj - xi) * (pt.y - yi)) / (yj - yi || 1e-9) + xi) {
      inside = !inside;
    }
  }
  return inside;
}

function segmentTangents(p1, p2) {
  const isLine = isZeroHandle(p1.outX, p1.outY) && isZeroHandle(p2.inX, p2.inY);
  const chordX = p2.x - p1.x, chordY = p2.y - p1.y;
  const chordLen = Math.hypot(chordX, chordY) || 1;
  if (isLine) {
    const tx = chordX / chordLen, ty = chordY / chordLen;
    return { t0: { x: tx, y: ty }, t1: { x: tx, y: ty }, chordLen, isLine: true };
  }
  let dx0 = p1.outX, dy0 = p1.outY;
  if (Math.hypot(dx0, dy0) < 0.05) { dx0 = p2.x + p2.inX - p1.x; dy0 = p2.y + p2.inY - p1.y; }
  if (Math.hypot(dx0, dy0) < 0.05) { dx0 = chordX; dy0 = chordY; }
  const l0 = Math.hypot(dx0, dy0) || 1;

  let dx1 = -p2.inX, dy1 = -p2.inY;
  if (Math.hypot(dx1, dy1) < 0.05) { dx1 = p2.x - (p1.x + p1.outX); dy1 = p2.y - (p1.y + p1.outY); }
  if (Math.hypot(dx1, dy1) < 0.05) { dx1 = chordX; dy1 = chordY; }
  const l1 = Math.hypot(dx1, dy1) || 1;
  return { t0: { x: dx0 / l0, y: dy0 / l0 }, t1: { x: dx1 / l1, y: dy1 / l1 }, chordLen, isLine: false };
}

function offsetSingleContour(contour, delta, orientSign) {
  const nodes = contour.nodes || [];
  const closed = contour.closed !== false;
  if (nodes.length < 2) return null;

  const segCount = closed ? nodes.length : nodes.length - 1;
  const segs = [];
  for (let i = 0; i < segCount; i++) {
    const p1 = nodes[i], p2 = nodes[(i + 1) % nodes.length];
    const info = segmentTangents(p1, p2);
    segs.push({ p1, p2, n0: { x: orientSign * info.t0.y, y: -orientSign * info.t0.x }, n1: { x: orientSign * info.t1.y, y: -orientSign * info.t1.x }, ...info });
  }

  const outNodes = [];
  for (let i = 0; i < nodes.length; i++) {
    const curr = nodes[i];
    if (!closed && (i === 0 || i === nodes.length - 1)) {
      const n = i === 0 ? segs[0].n0 : segs[segs.length - 1].n1;
      outNodes.push(makeNode(f(curr.x + n.x * delta), f(curr.y + n.y * delta), curr.inX, curr.inY, curr.outX, curr.outY, curr.mode));
      continue;
    }
    const nIn = segs[(i - 1 + segs.length) % segs.length].n1;
    const nOut = segs[i % segs.length].n0;
    const dot = clamp(nIn.x * nOut.x + nIn.y * nOut.y, -1, 1);
    const bx = nIn.x + nOut.x, by = nIn.y + nOut.y, bLen = Math.hypot(bx, by);

    if (bLen > 0.15) {
      const ux = bx / bLen, uy = by / bLen;
      const proj = ux * nIn.x + uy * nIn.y;
      if ((dot > 0.94 && proj > 0.5) || Math.abs(proj) > 0.35) {
        const dist = delta / (dot > 0.94 ? Math.max(0.5, proj) : proj);
        outNodes.push(makeNode(f(curr.x + ux * dist), f(curr.y + uy * dist), curr.inX, curr.inY, curr.outX, curr.outY, curr.mode));
        continue;
      }
    }
    outNodes.push(
      makeNode(f(curr.x + nIn.x * delta), f(curr.y + nIn.y * delta), curr.inX, curr.inY, 0, 0, 'corner'),
      makeNode(f(curr.x + nOut.x * delta), f(curr.y + nOut.y * delta), 0, 0, curr.outX, curr.outY, 'corner')
    );
  }

  if (outNodes.length === nodes.length) {
    const outSegCount = closed ? outNodes.length : outNodes.length - 1;
    for (let i = 0; i < outSegCount; i++) {
      if (segs[i].isLine) continue;
      const a = outNodes[i], b = outNodes[(i + 1) % outNodes.length];
      const ratio = clamp(Math.hypot(b.x - a.x, b.y - a.y) / Math.max(0.4, segs[i].chordLen), 0.12, 3.2);
      a.outX = f(a.outX * ratio); a.outY = f(a.outY * ratio);
      b.inX = f(b.inX * ratio); b.inY = f(b.inY * ratio);
    }
  }
  return { closed, nodes: outNodes };
}

export function offsetObjectContours(obj, delta) {
  const contours = getObjectContours(obj);
  if (contours.length === 0 || Math.abs(delta) < 0.05) return obj;
  const flatPolys = contours.map((c) => flattenContour(c, 12));
  const outContours = [];

  for (let i = 0; i < contours.length; i++) {
    const c = contours[i], poly = flatPolys[i];
    if (poly.length < 2) continue;
    let orientSign = 1;
    if (c.closed !== false && poly.length >= 3) {
      orientSign = signedAreaNodes(poly) >= 0 ? 1 : -1;
      let insideCount = 0;
      for (let j = 0; j < contours.length; j++) {
        if (i !== j && contours[j].closed !== false && flatPolys[j].length >= 3 && pointInPoly(poly[0], flatPolys[j])) {
          insideCount++;
        }
      }
      if (insideCount % 2 === 1) orientSign = -orientSign;
    }
    const res = offsetSingleContour(c, delta, orientSign);
    if (res && res.nodes.length >= 2) outContours.push(res);
  }

  if (outContours.length === 0) return obj;
  const clean = { ...obj };
  delete clean.nodes; delete clean.closed; delete clean.d;
  return { ...clean, kind: 'bezier', contours: outContours };
}

function perpDist(pt, a, b) {
  const dx = b.x - a.x, dy = b.y - a.y, lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-8) return Math.hypot(pt.x - a.x, pt.y - a.y);
  const t = clamp(((pt.x - a.x) * dx + (pt.y - a.y) * dy) / lenSq, 0, 1);
  return Math.hypot(pt.x - (a.x + t * dx), pt.y - (a.y + t * dy));
}

function rdpSimplify(pts, epsilon) {
  if (pts.length <= 2) return pts;
  let maxDist = 0, index = 0;
  const end = pts.length - 1;
  for (let i = 1; i < end; i++) {
    const d = perpDist(pts[i], pts[0], pts[end]);
    if (d > maxDist) { index = i; maxDist = d; }
  }
  if (maxDist > epsilon) {
    return [...rdpSimplify(pts.slice(0, index + 1), epsilon).slice(0, -1), ...rdpSimplify(pts.slice(index), epsilon)];
  }
  return [pts[0], pts[end]];
}

function buildOpenStrokeRibbon(contour, hw) {
  const pts = flattenContour(contour, 12);
  if (pts.length < 2) return null;
  const left = [], right = [];
  for (let i = 0; i < pts.length; i++) {
    const prev = pts[Math.max(0, i - 1)], next = pts[Math.min(pts.length - 1, i + 1)];
    const dx = next.x - prev.x, dy = next.y - prev.y, len = Math.hypot(dx, dy) || 1;
    const nx = dy / len, ny = -dx / len;
    left.push({ x: pts[i].x + nx * hw, y: pts[i].y + ny * hw });
    right.push({ x: pts[i].x - nx * hw, y: pts[i].y - ny * hw });
  }
  const capPoints = (center, fromPt, toPt) => {
    const a1 = Math.atan2(fromPt.y - center.y, fromPt.x - center.x);
    let diff = Math.atan2(toPt.y - center.y, toPt.x - center.x) - a1;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    const out = [];
    for (let s = 1; s <= 3; s++) {
      const a = a1 + (diff * s) / 4;
      out.push({ x: center.x + Math.cos(a) * hw, y: center.y + Math.sin(a) * hw });
    }
    return out;
  };
  const combined = [...left, ...capPoints(pts[pts.length - 1], left[left.length - 1], right[right.length - 1]), ...right.reverse(), ...capPoints(pts[0], right[0], left[0])];
  return { closed: true, nodes: rdpSimplify(combined, 0.25).map((p) => makeNode(f(p.x), f(p.y))) };
}

export function outlineStrokeObject(obj) {
  const contours = getObjectContours(obj);
  if (contours.length === 0) return obj;
  const hw = Math.max(1.5, obj.strokeWidth || 2) * 0.5;
  const closedList = contours.filter((c) => c.closed !== false);
  const openList = contours.filter((c) => c.closed === false);
  const resultContours = [];

  if (closedList.length > 0) {
    const tempObj = { ...obj, kind: 'bezier', contours: closedList };
    resultContours.push(...getObjectContours(offsetObjectContours(tempObj, hw)));
    for (const ic of getObjectContours(offsetObjectContours(tempObj, -hw))) {
      resultContours.push({ closed: true, nodes: [...ic.nodes].reverse() });
    }
  }
  for (const oc of openList) {
    const ribbon = buildOpenStrokeRibbon(oc, hw);
    if (ribbon) resultContours.push(ribbon);
  }
  if (resultContours.length === 0) return obj;

  const clean = { ...obj };
  delete clean.nodes; delete clean.closed; delete clean.d;
  return { ...clean, name: `${obj.name || 'Stroke'} Outline`, kind: 'bezier', contours: resultContours, fill: obj.stroke || obj.fill || '#38bdf8', fillOpacity: 1, fillRule: 'evenodd', strokeWidth: 0 };
}

export function simplifyObjectContours(obj, tolerance = 0.65) {
  const contours = getObjectContours(obj);
  if (contours.length === 0) return obj;

  const nextContours = [];
  for (const c of contours) {
    const closed = c.closed !== false;
    const pts = flattenContour(c, 10);
    if (pts.length < 3) { nextContours.push(c); continue; }
    const simp = rdpSimplify(closed ? [...pts, pts[0]] : pts, tolerance);
    if (closed && simp.length > 2) simp.pop();
    if (simp.length < 2) continue;

    let nodes = simp.map((p) => makeNode(f(p.x), f(p.y)));
    const n = nodes.length;
    nodes = nodes.map((nd, idx) => {
      if (!closed && (idx === 0 || idx === n - 1)) return nd;
      const prev = nodes[(idx - 1 + n) % n], next = nodes[(idx + 1) % n];
      const v1x = nd.x - prev.x, v1y = nd.y - prev.y, v2x = next.x - nd.x, v2y = next.y - nd.y;
      const dot = (v1x * v2x + v1y * v2y) / ((Math.hypot(v1x, v1y) || 1) * (Math.hypot(v2x, v2y) || 1));
      return dot > 0.62 ? computeSmoothHandlesForNode(nodes, idx, closed) : nd;
    });
    nextContours.push({ closed, nodes });
  }
  if (nextContours.length === 0) return obj;

  const clean = { ...obj };
  delete clean.nodes; delete clean.closed; delete clean.d;
  return { ...clean, kind: 'bezier', contours: nextContours };
}

export function splitObjectContours(obj, uidFn) {
  const contours = getObjectContours(obj);
  if (contours.length <= 1) return [obj];
  const clean = { ...obj };
  delete clean.nodes; delete clean.closed; delete clean.d;
  return contours.map((c, idx) => ({
    ...clean,
    id: uidFn ? uidFn() : `${obj.id}_p${idx}`,
    name: `${obj.name || 'Shape'} ${idx + 1}`,
    kind: 'bezier',
    contours: [c]
  }));
}

export function reflectPointAcrossAxis(x, y, px = 50, py = 50, deg = 0) {
  const rad = (deg * Math.PI) / 180;
  const ux = Math.sin(rad), uy = Math.cos(rad);
  const dot = (x - px) * ux + (y - py) * uy;
  return { x: 2 * (px + dot * ux) - x, y: 2 * (py + dot * uy) - y };
}

export function createMirrorCopyAtAxis(obj, px = 50, py = 50, deg = 0, uidFn) {
  return {
    ...transformObject(obj, (x, y) => reflectPointAcrossAxis(x, y, px, py, deg)),
    id: uidFn ? uidFn() : `mir_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
    name: `${obj.name || 'Shape'} Mirror`
  };
}

export function computeRepeatAngles(count = 5, startDeg = 0, spreadDeg = 360) {
  const n = Math.max(1, Math.min(20, Math.round(count)));
  const angles = [];
  if (spreadDeg >= 360 && Math.abs(startDeg) < 0.5) {
    const step = 360 / (n + 1);
    for (let i = 1; i <= n; i++) angles.push(Number((i * step).toFixed(1)));
    return angles;
  }
  if (n === 1) {
    return [Number((Math.abs(startDeg) >= 0.5 ? startDeg : spreadDeg >= 360 ? 180 : spreadDeg).toFixed(1))];
  }
  const step = spreadDeg >= 360 ? 360 / n : spreadDeg / (n - 1);
  for (let i = 0; i < n; i++) angles.push(Number((startDeg + i * step).toFixed(1)));
  return angles;
}

export function createRadialRepeatAngles(obj, angles = [], cx = 50, cy = 50, uidFn) {
  return (angles || []).map((deg, i) => {
    const rad = (deg * Math.PI) / 180;
    const cos = Math.cos(rad), sin = Math.sin(rad);
    return {
      ...transformObject(obj, (x, y) => {
        const rx = x - cx, ry = y - cy;
        return { x: cx + rx * cos - ry * sin, y: cy + rx * sin + ry * cos };
      }),
      id: uidFn ? uidFn() : `rad_${Date.now().toString(36)}_${i}`,
      name: `${obj.name || 'Shape'} ${i + 1}`
    };
  });
}

function shapeElToPathD(el) {
  const tag = el.tagName?.toLowerCase();
  const num = (attr, def = 0) => parseFloat(el.getAttribute(attr) || def) || 0;
  if (tag === 'path') return el.getAttribute('d') || '';
  if (tag === 'rect') {
    const x = num('x'), y = num('y'), w = num('width'), h = num('height');
    let rx = num('rx'), ry = num('ry');
    if (rx && !ry) ry = rx; if (ry && !rx) rx = ry;
    rx = Math.min(rx, w / 2); ry = Math.min(ry, h / 2);
    if (rx <= 0 || ry <= 0) return `M ${x} ${y} L ${x + w} ${y} L ${x + w} ${y + h} L ${x} ${y + h} Z`;
    return `M ${x + rx} ${y} L ${x + w - rx} ${y} A ${rx} ${ry} 0 0 1 ${x + w} ${y + ry} L ${x + w} ${y + h - ry} A ${rx} ${ry} 0 0 1 ${x + w - rx} ${y + h} L ${x + rx} ${y + h} A ${rx} ${ry} 0 0 1 ${x} ${y + h - ry} L ${x} ${y + ry} A ${rx} ${ry} 0 0 1 ${x + rx} ${y} Z`;
  }
  if (tag === 'circle') {
    const cx = num('cx'), cy = num('cy'), r = num('r');
    return r > 0 ? `M ${cx - r} ${cy} A ${r} ${r} 0 1 0 ${cx + r} ${cy} A ${r} ${r} 0 1 0 ${cx - r} ${cy} Z` : '';
  }
  if (tag === 'ellipse') {
    const cx = num('cx'), cy = num('cy'), rx = num('rx'), ry = num('ry');
    return rx > 0 && ry > 0 ? `M ${cx - rx} ${cy} A ${rx} ${ry} 0 1 0 ${cx + rx} ${cy} A ${rx} ${ry} 0 1 0 ${cx - rx} ${cy} Z` : '';
  }
  if (tag === 'polygon' || tag === 'polyline') {
    const pts = (el.getAttribute('points') || '').trim().split(/[\s,]+/).map(parseFloat).filter(Number.isFinite);
    if (pts.length < 4) return '';
    let d = `M ${pts[0]} ${pts[1]}`;
    for (let i = 2; i < pts.length - 1; i += 2) d += ` L ${pts[i]} ${pts[i + 1]}`;
    return tag === 'polygon' ? d + ' Z' : d;
  }
  if (tag === 'line') return `M ${num('x1')} ${num('y1')} L ${num('x2')} ${num('y2')}`;
  return '';
}

export function parseSvgToObjects(rawText, defaultFill = '#38bdf8', defaultStroke = '#ffffff', uidFn) {
  const txt = (rawText || '').trim();
  if (!txt) return [];
  const created = [];
  const makeId = () => (uidFn ? uidFn() : `svg_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`);

  if (!txt.includes('<')) {
    const contours = pathDToContours(txt);
    if (contours.length === 0) return [];
    const hasOpen = contours.some((c) => c.closed === false);
    created.push({ id: makeId(), name: 'SVG Path', kind: 'bezier', contours, fillRule: 'evenodd', fill: defaultFill, fillOpacity: hasOpen ? 0 : 0.9, stroke: defaultStroke, strokeWidth: hasOpen ? 1.8 : 0.6, strokeDash: false, visible: true, locked: false });
  } else {
    const wrapped = txt.includes('<svg') ? txt : `<svg xmlns="http://www.w3.org/2000/svg">${txt}</svg>`;
    const doc = new DOMParser().parseFromString(wrapped, 'image/svg+xml');
    if (doc.querySelector('parsererror')) return [];
    doc.querySelectorAll('path, rect, circle, ellipse, polygon, polyline, line').forEach((el, idx) => {
      const d = shapeElToPathD(el);
      const contours = d ? pathDToContours(d) : [];
      if (contours.length === 0) return;
      const fillAttr = el.getAttribute('fill'), strokeAttr = el.getAttribute('stroke');
      const swAttr = parseFloat(el.getAttribute('stroke-width'));
      const fillNone = fillAttr === 'none' || fillAttr === 'transparent';
      const hasOpen = contours.some((c) => c.closed === false);
      created.push({
        id: makeId(), name: `SVG ${idx + 1}`, kind: 'bezier', contours,
        fillRule: el.getAttribute('fill-rule') === 'nonzero' ? 'nonzero' : 'evenodd',
        fill: fillAttr && !fillNone && !fillAttr.startsWith('url(') ? fillAttr : defaultFill,
        fillOpacity: fillNone || hasOpen ? 0 : 0.92,
        stroke: strokeAttr && strokeAttr !== 'none' && !strokeAttr.startsWith('url(') ? strokeAttr : defaultStroke,
        strokeWidth: Number.isFinite(swAttr) ? clamp(swAttr, 0, 8) : fillNone || hasOpen ? 1.6 : 0.6,
        strokeDash: Boolean(el.getAttribute('stroke-dasharray')), visible: true, locked: false
      });
    });
  }
  if (created.length === 0) return [];
  const { objects: norm } = normalizeObjectsToViewBox(created, 14);
  return norm.map((o) => ({ ...o, d: contoursToPath(getObjectContours(o)) ? undefined : o.d }));
}

export function exportObjectsToSvg(objects) {
  const vis = (objects || []).filter((o) => o.visible !== false);
  const defs = [], paths = [];

  vis.forEach((obj, idx) => {
    const d = getObjectPathD(obj);
    if (!d) return;
    let fillAttr = obj.fill || '#38bdf8';
    if (typeof obj.fill === 'string' && obj.fill.includes('gradient')) {
      const parsed = parseGradientCss(obj.fill);
      if (parsed) {
        const gid = `g_${idx}`;
        const stopsXml = parsed.stops.map((st) => {
          const s = splitSvgStopColor(st.color);
          return `<stop offset="${clamp(st.pos, 0, 100)}%" stop-color="${s.color}" stop-opacity="${s.opacity}" />`;
        }).join('');
        if (parsed.type === 'radial') {
          defs.push(`<radialGradient id="${gid}" gradientUnits="objectBoundingBox" cx="${(parsed.cx ?? 50) / 100}" cy="${(parsed.cy ?? 50) / 100}" r="0.65">${stopsXml}</radialGradient>`);
        } else {
          const rad = (((parsed.angle ?? 135) - 90) * Math.PI) / 180;
          const dx = Math.cos(rad) * 0.5, dy = Math.sin(rad) * 0.5;
          defs.push(`<linearGradient id="${gid}" gradientUnits="objectBoundingBox" x1="${f(0.5 - dx)}" y1="${f(0.5 - dy)}" x2="${f(0.5 + dx)}" y2="${f(0.5 + dy)}">${stopsXml}</linearGradient>`);
        }
        fillAttr = `url(#${gid})`;
      }
    }
    const fillOp = obj.fillOpacity ?? 1;
    const hasOpen = getObjectContours(obj).some((c) => c.closed === false);
    const sw = (obj.strokeWidth || 0) > 0 ? obj.strokeWidth : hasOpen ? 1.8 : 0;
    const strokeAttr = sw > 0 ? (obj.stroke || '#ffffff') : 'none';
    const dashAttr = obj.strokeDash && sw > 0 ? ' stroke-dasharray="4 3"' : '';
    paths.push(`  <path d="${d}" fill="${fillOp <= 0 ? 'none' : fillAttr}" fill-opacity="${fillOp}" fill-rule="${obj.fillRule || 'evenodd'}" stroke="${strokeAttr}" stroke-width="${sw}"${dashAttr} stroke-linecap="round" stroke-linejoin="round" />`);
  });

  const defsBlock = defs.length > 0 ? `  <defs>\n    ${defs.join('\n    ')}\n  </defs>\n` : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="512" height="512">\n${defsBlock}${paths.join('\n')}\n</svg>`;
}
