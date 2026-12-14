import {
  FillRule,
  PathBoolean,
  PathBooleanOperation,
  pathFromPathData,
  pathToPathData
} from 'path-bool';
import { getObjectBounds, getObjectPathD } from './shapeVectorEngine';
import { parseGradientCss } from '../color/colorPalette';

let hitCtx = null;
function getHitCtx() {
  if (!hitCtx && typeof document !== 'undefined') {
    const c = document.createElement('canvas');
    c.width = 4;
    c.height = 4;
    hitCtx = c.getContext('2d');
  }
  return hitCtx;
}

export function hitTestObjects(objects, svgPt) {
  const ctx = getHitCtx();
  if (!ctx || !objects?.length) return null;

  for (let i = objects.length - 1; i >= 0; i--) {
    const obj = objects[i];
    if (obj.visible === false || obj.locked) continue;
    const d = getObjectPathD(obj);
    if (!d) continue;
    try {
      const p2d = new Path2D(d);
      const isClosed = obj.kind !== 'bezier' || obj.closed !== false;
      if (isClosed && (obj.fillOpacity ?? 1) > 0) {
        if (ctx.isPointInPath(p2d, svgPt.x, svgPt.y, obj.fillRule || 'evenodd')) {
          return obj;
        }
      }
      ctx.lineWidth = Math.max(4.5, (obj.strokeWidth || 0) + 3);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      if (ctx.isPointInStroke(p2d, svgPt.x, svgPt.y)) {
        return obj;
      }
    } catch {}
  }
  return null;
}

export function createShapeArrangement(objects) {
  const closedObjs = (objects || []).filter(
    (o) => o.visible !== false && !o.locked && (o.kind !== 'bezier' || o.closed !== false)
  );
  if (closedObjs.length === 0) return null;

  const inputs = [];
  const objMeta = [];

  for (const obj of closedObjs) {
    const d = getObjectPathD(obj);
    if (!d) continue;
    try {
      const path = pathFromPathData(d);
      if (!path || path.length === 0) continue;
      const fillRule = obj.fillRule === 'nonzero' ? FillRule.NonZero : FillRule.EvenOdd;
      inputs.push({ path, fillRule });
      objMeta.push({ obj, path, fillRule, bounds: getObjectBounds(obj) });
    } catch {}
  }

  if (inputs.length === 0) return null;

  try {
    const pb = new PathBoolean(inputs);
    const rawFaces = pb.getFaces();
    const faces = [];

    for (let i = 0; i < rawFaces.length; i++) {
      const fd = pathToPathData(rawFaces[i]);
      if (!fd) continue;
      try {
        faces.push({ index: i, d: fd, p2d: new Path2D(fd) });
      } catch {}
    }

    return { pb, objMeta, faces };
  } catch {
    return null;
  }
}

export function findFaceAtPoint(arrangement, svgPt) {
  const ctx = getHitCtx();
  if (!ctx || !arrangement?.faces?.length) return null;

  for (const face of arrangement.faces) {
    if (ctx.isPointInPath(face.p2d, svgPt.x, svgPt.y, 'evenodd')) {
      return face;
    }
  }
  return null;
}

export function previewSelectedFaces(arrangement, indexSet) {
  if (!arrangement?.pb || !indexSet || indexSet.size === 0) return '';
  try {
    const merged = arrangement.pb.buildShape(Array.from(indexSet));
    return pathToPathData(merged) || '';
  } catch {
    return '';
  }
}

function boundsOverlap(a, b) {
  return !(a.maxX < b.minX - 0.5 || b.maxX < a.minX - 0.5 || a.maxY < b.minY - 0.5 || b.maxY < a.minY - 0.5);
}

export function applyShapeBuilder({ allObjects, arrangement, selectedIndices, mode = 'merge' }) {
  if (!arrangement?.pb || !selectedIndices || selectedIndices.size === 0) return allObjects;

  let pickedPath;
  let pickedD;
  try {
    pickedPath = arrangement.pb.buildShape(Array.from(selectedIndices));
    pickedD = pathToPathData(pickedPath);
  } catch {
    return allObjects;
  }
  if (!pickedD) return allObjects;

  const pickedBounds = getObjectBounds({ kind: 'path', d: pickedD });
  const activeIdSet = new Set(arrangement.objMeta.map((m) => m.obj.id));
  const untouched = allObjects.filter((o) => !activeIdSet.has(o.id));

  let topStyleObj = arrangement.objMeta[arrangement.objMeta.length - 1]?.obj;
  const updatedActive = [];

  for (const meta of arrangement.objMeta) {
    const { obj, path, fillRule, bounds } = meta;
    if (!boundsOverlap(bounds, pickedBounds)) {
      updatedActive.push(obj);
      continue;
    }

    let touches = false;
    try {
      const inter = new PathBoolean([
        { path, fillRule },
        { path: pickedPath, fillRule: FillRule.EvenOdd }
      ]).get(PathBooleanOperation.Intersection);
      touches = inter.length > 0;
    } catch {}

    if (!touches) {
      updatedActive.push(obj);
      continue;
    }

    topStyleObj = obj;
    try {
      const diffPaths = new PathBoolean([
        { path, fillRule },
        { path: pickedPath, fillRule: FillRule.EvenOdd }
      ]).get(PathBooleanOperation.Difference);

      const diffD = diffPaths.map(pathToPathData).filter(Boolean).join(' ');
      if (diffD) {
        updatedActive.push({
          ...obj,
          kind: 'path',
          d: diffD,
          fillRule: 'evenodd'
        });
      }
    } catch {
      updatedActive.push(obj);
    }
  }

  if (mode === 'merge') {
    const base = topStyleObj || {};
    updatedActive.push({
      id: `sb_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
      name: 'Merged Shape',
      kind: 'path',
      d: pickedD,
      fillRule: 'evenodd',
      fill: base.fill || '#38bdf8',
      fillOpacity: base.fillOpacity ?? 0.88,
      stroke: base.stroke || '#ffffff',
      strokeWidth: base.strokeWidth ?? 0.8,
      strokeDash: Boolean(base.strokeDash),
      visible: true,
      locked: false
    });
  }

  return [...untouched, ...updatedActive];
}

export function runQuickBoolean(allObjects, selectedIds, op = 'union') {
  const targets = allObjects.filter(
    (o) => selectedIds.includes(o.id) && o.visible !== false && (o.kind !== 'bezier' || o.closed !== false)
  );
  if (targets.length < 2) return allObjects;

  const inputs = [];
  for (const obj of targets) {
    const d = getObjectPathD(obj);
    if (!d) continue;
    try {
      inputs.push({
        path: pathFromPathData(d),
        fillRule: obj.fillRule === 'nonzero' ? FillRule.NonZero : FillRule.EvenOdd
      });
    } catch {}
  }
  if (inputs.length < 2) return allObjects;

  try {
    const pb = new PathBoolean(inputs);
    const opEnum = op === 'subtract' ? PathBooleanOperation.Difference : PathBooleanOperation.Union;
    const resPaths = pb.get(opEnum);
    const resD = resPaths.map(pathToPathData).filter(Boolean).join(' ');
    if (!resD) return allObjects;

    const selSet = new Set(selectedIds);
    const firstIdx = allObjects.findIndex((o) => selSet.has(o.id));
    const base = targets[0];
    const merged = {
      ...base,
      id: `bool_${Date.now().toString(36)}`,
      name: op === 'subtract' ? 'Cut Shape' : 'Union Shape',
      kind: 'path',
      d: resD,
      fillRule: 'evenodd'
    };

    const out = allObjects.filter((o) => !selSet.has(o.id));
    out.splice(Math.max(0, firstIdx), 0, merged);
    return out;
  } catch {
    return allObjects;
  }
}

function resolveCanvasFill(ctx, colorStr) {
  const parsed = parseGradientCss(colorStr || '');
  if (!parsed || parsed.stops.length < 2) return colorStr || '#38bdf8';
  let grad;
  if (parsed.type === 'radial') {
    grad = ctx.createRadialGradient(parsed.cx ?? 50, parsed.cy ?? 50, 0, parsed.cx ?? 50, parsed.cy ?? 50, 68);
  } else {
    const rad = (((parsed.angle ?? 135) - 90) * Math.PI) / 180;
    const dx = Math.cos(rad) * 50;
    const dy = Math.sin(rad) * 50;
    grad = ctx.createLinearGradient(50 - dx, 50 - dy, 50 + dx, 50 + dy);
  }
  parsed.stops.forEach((st, idx) => {
    grad.addColorStop(Math.max(0, Math.min(1, (st.pos ?? (idx / (parsed.stops.length - 1)) * 100) / 100)), st.color);
  });
  return grad;
}

export function renderObjectsToPng(objects, size = 960) {
  const can = document.createElement('canvas');
  can.width = size;
  can.height = size;
  const ctx = can.getContext('2d');
  const scale = size / 100;

  for (const obj of objects) {
    if (obj.visible === false) continue;
    const d = getObjectPathD(obj);
    if (!d) continue;
    let p2d;
    try { p2d = new Path2D(d); } catch { continue; }

    ctx.save();
    ctx.scale(scale, scale);

    const isClosed = obj.kind !== 'bezier' || obj.closed !== false;
    const fillOp = isClosed ? (obj.fillOpacity ?? 1) : 0;

    if (fillOp > 0) {
      ctx.save();
      ctx.globalAlpha = fillOp;
      ctx.fillStyle = resolveCanvasFill(ctx, obj.fill || '#38bdf8');
      ctx.fill(p2d, obj.fillRule || 'evenodd');
      ctx.restore();
    }

    if ((obj.strokeWidth || 0) > 0 || !isClosed) {
      ctx.strokeStyle = resolveCanvasFill(ctx, obj.stroke || obj.fill || '#ffffff');
      ctx.lineWidth = (obj.strokeWidth || 0) > 0 ? obj.strokeWidth : 2;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      if (obj.strokeDash) ctx.setLineDash([4, 3]);
      ctx.stroke(p2d);
    }

    ctx.restore();
  }

  const { data } = ctx.getImageData(0, 0, size, size);
  let minX = size, minY = size, maxX = -1, maxY = -1;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (data[(y * size + x) * 4 + 3] > 4) {
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < minX || maxY < minY) return null;

  const pad = 10;
  minX = Math.max(0, minX - pad);
  minY = Math.max(0, minY - pad);
  maxX = Math.min(size - 1, maxX + pad);
  maxY = Math.min(size - 1, maxY + pad);

  const cw = maxX - minX + 1;
  const ch = maxY - minY + 1;
  const out = document.createElement('canvas');
  out.width = cw;
  out.height = ch;
  out.getContext('2d').drawImage(can, minX, minY, cw, ch, 0, 0, cw, ch);

  return {
    src: out.toDataURL('image/png'),
    width: Math.max(40, Math.round((cw / size) * 260))
  };
}
