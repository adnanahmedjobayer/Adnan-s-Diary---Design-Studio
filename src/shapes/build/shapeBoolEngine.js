import {
  FillRule,
  PathBoolean,
  PathBooleanOperation,
  pathFromPathData,
  pathToPathData
} from 'path-bool';
import {
  contoursToPath,
  getObjectBounds,
  getObjectContours,
  getObjectPathD,
  pathDToContours
} from './shapeVectorEngine';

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

export function isObjectClosed(obj) {
  if (!obj) return false;
  if (obj.kind !== 'bezier') return true;
  const contours = getObjectContours(obj);
  return contours.length > 0 && contours.every((c) => c.closed !== false);
}

function sanitizePathData(d) {
  if (!d) return '';
  const contours = pathDToContours(d);
  if (contours.length > 0) return contoursToPath(contours);
  return d;
}

function pathDataToEditableProps(d) {
  const contours = pathDToContours(d);
  if (contours.length > 0) {
    return { kind: 'bezier', contours, fillRule: 'evenodd' };
  }
  return { kind: 'path', d, fillRule: 'evenodd' };
}

function findInteriorPoint(p2d, bounds) {
  const ctx = getHitCtx();
  if (!ctx || !p2d || !bounds) return null;

  if (ctx.isPointInPath(p2d, bounds.cx, bounds.cy, 'evenodd')) {
    return { x: bounds.cx, y: bounds.cy };
  }

  let bestSpan = -1;
  let bestPt = null;
  const rows = 9;
  const cols = 15;

  for (let r = 1; r < rows; r++) {
    const y = bounds.minY + (bounds.height * r) / rows;
    let runStart = null;
    for (let c = 0; c <= cols; c++) {
      const x = bounds.minX + (bounds.width * c) / cols;
      const inside = c < cols && ctx.isPointInPath(p2d, x, y, 'evenodd');
      if (inside && runStart === null) {
        runStart = x;
      } else if (!inside && runStart !== null) {
        const span = x - runStart;
        if (span > bestSpan) {
          const midX = (runStart + x) / 2;
          if (ctx.isPointInPath(p2d, midX, y, 'evenodd')) {
            bestSpan = span;
            bestPt = { x: midX, y };
          }
        }
        runStart = null;
      }
    }
  }
  if (bestPt) return bestPt;

  for (let r = 1; r <= 12; r++) {
    const y = bounds.minY + (bounds.height * r) / 13;
    for (let c = 1; c <= 12; c++) {
      const x = bounds.minX + (bounds.width * c) / 13;
      if (ctx.isPointInPath(p2d, x, y, 'evenodd')) {
        return { x, y };
      }
    }
  }
  return null;
}

function boundsOverlap(a, b, pad = 0.3) {
  return !(
    a.maxX < b.minX - pad ||
    b.maxX < a.minX - pad ||
    a.maxY < b.minY - pad ||
    b.maxY < a.minY - pad
  );
}

export function hitTestObjects(objects, svgPt, hitTol = 4.5) {
  const ctx = getHitCtx();
  if (!ctx || !objects?.length) return null;

  for (let i = objects.length - 1; i >= 0; i--) {
    const obj = objects[i];
    if (obj.visible === false || obj.locked) continue;
    const d = getObjectPathD(obj);
    if (!d) continue;
    try {
      const p2d = new Path2D(d);
      const closed = isObjectClosed(obj);
      if (closed && (obj.fillOpacity ?? 1) > 0) {
        if (ctx.isPointInPath(p2d, svgPt.x, svgPt.y, obj.fillRule || 'evenodd')) {
          return obj;
        }
      }
      ctx.lineWidth = Math.max(hitTol, (obj.strokeWidth || 0) + hitTol * 0.75);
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
  const ctx = getHitCtx();
  const closedObjs = (objects || []).filter(
    (o) => o.visible !== false && !o.locked && isObjectClosed(o)
  );
  if (closedObjs.length === 0) return null;

  const inputs = [];
  const objMeta = [];

  for (const obj of closedObjs) {
    const rawD = getObjectPathD(obj);
    const d = sanitizePathData(rawD);
    if (!d) continue;
    try {
      const path = pathFromPathData(d);
      if (!path || path.length === 0) continue;
      const fillRule = obj.fillRule === 'nonzero' ? FillRule.NonZero : FillRule.EvenOdd;
      const p2d = new Path2D(d);
      inputs.push({ path, fillRule });
      objMeta.push({
        obj,
        d,
        p2d,
        fillRuleStr: obj.fillRule === 'nonzero' ? 'nonzero' : 'evenodd',
        bounds: getObjectBounds(obj),
        faceSet: new Set()
      });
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
        const p2d = new Path2D(fd);
        const bounds = getObjectBounds({ kind: 'path', d: fd });
        const area = bounds.width * bounds.height;
        if (area < 0.02) continue;
        const interiorPt = findInteriorPoint(p2d, bounds);
        const face = { index: i, d: fd, p2d, bounds, area, interiorPt };
        faces.push(face);

        if (ctx && interiorPt) {
          for (const meta of objMeta) {
            if (!boundsOverlap(meta.bounds, bounds, 0.5)) continue;
            if (ctx.isPointInPath(meta.p2d, interiorPt.x, interiorPt.y, meta.fillRuleStr)) {
              meta.faceSet.add(i);
            }
          }
        }
      } catch {}
    }

    const facesHitOrder = [...faces].sort((a, b) => a.area - b.area);
    return { pb, objMeta, faces, facesHitOrder };
  } catch {
    return null;
  }
}

export function findFaceAtPoint(arrangement, svgPt) {
  const ctx = getHitCtx();
  const list = arrangement?.facesHitOrder || arrangement?.faces;
  if (!ctx || !list?.length) return null;

  for (const face of list) {
    if (
      svgPt.x < face.bounds.minX - 0.2 ||
      svgPt.x > face.bounds.maxX + 0.2 ||
      svgPt.y < face.bounds.minY - 0.2 ||
      svgPt.y > face.bounds.maxY + 0.2
    ) {
      continue;
    }
    if (ctx.isPointInPath(face.p2d, svgPt.x, svgPt.y, 'evenodd')) {
      return face;
    }
  }
  return null;
}

export function findFacesAlongSegment(arrangement, p1, p2) {
  if (!arrangement || !p1 || !p2) return [];
  const dist = Math.hypot(p2.x - p1.x, p2.y - p1.y);
  const steps = Math.max(1, Math.min(28, Math.ceil(dist / 1.4)));
  const found = [];
  const seen = new Set();

  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const pt = { x: p1.x + (p2.x - p1.x) * t, y: p1.y + (p2.y - p1.y) * t };
    const hit = findFaceAtPoint(arrangement, pt);
    if (hit && !seen.has(hit.index)) {
      seen.add(hit.index);
      found.push(hit);
    }
  }
  return found;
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

export function applyShapeBuilder({ allObjects, arrangement, selectedIndices, mode = 'merge' }) {
  if (!arrangement?.pb || !selectedIndices || selectedIndices.size === 0) return allObjects;

  let pickedD = '';
  if (mode === 'merge') {
    try {
      const pickedPath = arrangement.pb.buildShape(Array.from(selectedIndices));
      pickedD = pathToPathData(pickedPath) || '';
    } catch {
      return allObjects;
    }
    if (!pickedD) return allObjects;
  }

  const activeIdSet = new Set(arrangement.objMeta.map((m) => m.obj.id));
  const untouched = allObjects.filter((o) => !activeIdSet.has(o.id));

  let topStyleObj = arrangement.objMeta[arrangement.objMeta.length - 1]?.obj;
  const updatedActive = [];

  for (const meta of arrangement.objMeta) {
    const { obj, faceSet } = meta;
    let touches = false;
    for (const idx of selectedIndices) {
      if (faceSet.has(idx)) {
        touches = true;
        break;
      }
    }

    if (!touches) {
      updatedActive.push(obj);
      continue;
    }

    topStyleObj = obj;
    const remaining = [];
    for (const idx of faceSet) {
      if (!selectedIndices.has(idx)) {
        remaining.push(idx);
      }
    }

    if (remaining.length > 0) {
      try {
        const diffPath = arrangement.pb.buildShape(remaining);
        const diffD = pathToPathData(diffPath);
        if (diffD) {
          const cleanObj = { ...obj };
          delete cleanObj.nodes;
          delete cleanObj.closed;
          delete cleanObj.d;
          updatedActive.push({
            ...cleanObj,
            ...pathDataToEditableProps(diffD)
          });
        }
      } catch {
        updatedActive.push(obj);
      }
    }
  }

  if (mode === 'merge' && pickedD) {
    const base = topStyleObj || {};
    updatedActive.push({
      id: `sb_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
      name: 'Merged Shape',
      ...pathDataToEditableProps(pickedD),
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

const OP_MAP = {
  union: PathBooleanOperation.Union,
  subtract: PathBooleanOperation.Difference,
  intersect: PathBooleanOperation.Intersection,
  exclude: PathBooleanOperation.Exclusion
};

const OP_NAMES = {
  union: 'Union Shape',
  subtract: 'Cut Shape',
  intersect: 'Intersect Shape',
  exclude: 'Exclude Shape'
};

function runPairBoolean(dA, ruleA, dB, ruleB, op) {
  const cleanA = sanitizePathData(dA);
  const cleanB = sanitizePathData(dB);
  if (!cleanA && !cleanB) return '';
  if (!cleanA) return op === 'union' || op === 'exclude' ? cleanB : '';
  if (!cleanB) return op === 'union' || op === 'subtract' || op === 'exclude' ? cleanA : '';

  const bA = getObjectBounds({ kind: 'path', d: cleanA });
  const bB = getObjectBounds({ kind: 'path', d: cleanB });

  if (!boundsOverlap(bA, bB, 0.25)) {
    if (op === 'union' || op === 'exclude') return `${cleanA} ${cleanB}`;
    if (op === 'subtract') return cleanA;
    return '';
  }

  if (cleanA === cleanB) {
    if (op === 'union' || op === 'intersect') return cleanA;
    return '';
  }

  try {
    const pathA = pathFromPathData(cleanA);
    const pathB = pathFromPathData(cleanB);
    if (!pathA?.length || !pathB?.length) return cleanA;

    const pb = new PathBoolean([
      { path: pathA, fillRule: ruleA === 'nonzero' ? FillRule.NonZero : FillRule.EvenOdd },
      { path: pathB, fillRule: ruleB === 'nonzero' ? FillRule.NonZero : FillRule.EvenOdd }
    ]);
    const opEnum = OP_MAP[op] ?? PathBooleanOperation.Union;
    const resPaths = pb.get(opEnum);
    return resPaths.map(pathToPathData).filter(Boolean).join(' ');
  } catch {
    return op === 'union' ? `${cleanA} ${cleanB}` : cleanA;
  }
}

export function runQuickBoolean(allObjects, selectedIds, op = 'union') {
  const objMap = new Map(allObjects.map((o) => [o.id, o]));
  const targets = selectedIds
    .map((id) => objMap.get(id))
    .filter((o) => o && o.visible !== false && isObjectClosed(o));

  if (targets.length < 2) return allObjects;

  let accD = sanitizePathData(getObjectPathD(targets[0]));
  let accRule = targets[0].fillRule || 'evenodd';

  for (let i = 1; i < targets.length; i++) {
    const nextD = sanitizePathData(getObjectPathD(targets[i]));
    const nextRule = targets[i].fillRule || 'evenodd';
    accD = runPairBoolean(accD, accRule, nextD, nextRule, op);
    accRule = 'evenodd';
    if (!accD) break;
  }

  if (!accD) {
    return allObjects;
  }

  const selSet = new Set(targets.map((t) => t.id));
  const firstIdx = allObjects.findIndex((o) => selSet.has(o.id));
  const base = { ...targets[0] };
  delete base.nodes;
  delete base.closed;
  delete base.d;

  const merged = {
    ...base,
    id: `bool_${Date.now().toString(36)}`,
    name: OP_NAMES[op] || 'Bool Shape',
    ...pathDataToEditableProps(accD)
  };

  const out = allObjects.filter((o) => !selSet.has(o.id));
  out.splice(Math.max(0, firstIdx), 0, merged);
  return out;
}
