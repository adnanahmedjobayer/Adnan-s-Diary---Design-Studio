import { useEffect, useMemo, useRef, useState } from 'react';
import { showToast } from '../../utils/mediaCache';
import {
  combineObjectsToCompound,
  computeSmoothHandlesForNode,
  createPrimitiveObject,
  findClosestSegmentPoint,
  getGroupBounds,
  getObjectBounds,
  getObjectContours,
  getObjectPathD,
  isZeroHandle,
  joinOpenContoursObject,
  makeNode,
  normalizeObjectsToViewBox,
  roundAllCornersObject,
  roundCornerNode,
  snapHandleVector,
  splitBezierSegmentAtT,
  transformObject
} from './shapeVectorEngine';
import {
  applyShapeBuilder,
  createShapeArrangement,
  findFacesAlongSegment,
  hitTestObjects,
  isObjectClosed,
  previewSelectedFaces,
  runQuickBoolean
} from './shapeBoolEngine';
import {
  computeRepeatAngles,
  createMirrorCopyAtAxis,
  createRadialRepeatAngles,
  exportObjectsToSvg,
  offsetObjectContours,
  outlineStrokeObject,
  parseSvgToObjects,
  reflectPointAcrossAxis,
  simplifyObjectContours,
  splitObjectContours
} from './shapePathOps';

export const SHAPE_CATALOG = [
  { id: 'circle', label: 'Circle' },
  { id: 'rect', label: 'Box' },
  { id: 'triangle', label: 'Triangle' },
  { id: 'polygon', label: 'Polygon' },
  { id: 'star', label: 'Star' },
  { id: 'ring', label: 'Ring' },
  { id: 'capsule', label: 'Capsule' },
  { id: 'heart', label: 'Heart' },
  { id: 'arrow', label: 'Arrow' },
  { id: 'arch', label: 'Crescent' }
];

export const uid = () => `obj_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
const f = (n) => Number(n.toFixed(3));

function makeObjFromPrim(kind, cx, cy, fill, stroke, opts = {}) {
  const prim = createPrimitiveObject(kind, {
    cx,
    cy,
    r: 22,
    sides: opts.sides ?? 5,
    innerPct: opts.innerPct ?? 46,
    cornerRadius: opts.cornerRadius ?? 0
  });
  return {
    id: uid(),
    name: SHAPE_CATALOG.find((s) => s.id === kind)?.label || 'Shape',
    ...prim,
    fillRule: 'evenodd',
    fill,
    fillOpacity: 0.88,
    stroke,
    strokeWidth: 0.7,
    strokeDash: false,
    visible: true,
    locked: false
  };
}

function withContours(obj, contours) {
  const clean = { ...obj };
  delete clean.nodes;
  delete clean.closed;
  delete clean.d;
  return { ...clean, kind: 'bezier', contours };
}

export function useShapeStudio({
  snapOn,
  gridOn,
  zoom,
  pan,
  setZoom,
  setPan,
  boxW,
  boxH,
  onAddToCanvas,
  onSaveAndAdd
}) {
  const svgRef = useRef(null);

  const [objects, setObjects] = useState(() => [
    makeObjFromPrim('circle', 41, 50, '#38bdf8', '#e0f2fe'),
    makeObjFromPrim('circle', 59, 50, '#fda4af', '#ffe4e6')
  ]);
  const [history, setHistory] = useState({ past: [], future: [] });
  const [selectedIds, setSelectedIds] = useState([]);
  const [multiSelect, setMultiSelect] = useState(false);

  const [tool, setTool] = useState('select');
  const [subTool, setSubTool] = useState(null);
  const [layersOpen, setLayersOpen] = useState(false);

  const [sbMode, setSbMode] = useState('merge');
  const [sbPreviewD, setSbPreviewD] = useState('');
  const [wireframe, setWireframe] = useState(false);

  const [activeColor, setActiveColor] = useState('#38bdf8');
  const [activeStroke, setActiveStroke] = useState('#ffffff');
  const [shapeSides, setShapeSides] = useState(5);
  const [shapeInnerPct, setShapeInnerPct] = useState(46);
  const [shapeCornerR, setShapeCornerR] = useState(3);
  const [nodeRoundR, setNodeRoundR] = useState(3.5);
  const [shapeName, setShapeName] = useState('');
  const [exportMode, setExportMode] = useState('compound');
  const [svgDraft, setSvgDraft] = useState('');

  const [lockRatio, setLockRatio] = useState(true);
  const [wDraft, setWDraft] = useState('');
  const [hDraft, setHDraft] = useState('');
  const [rotSliderDeg, setRotSliderDeg] = useState(0);

  const [symTab, setSymTab] = useState('mirror');
  const [mirrorAxis, setMirrorAxis] = useState({ px: 50, py: 50, deg: 0 });
  const [repeatCount, setRepeatCount] = useState(5);
  const [repeatStartDeg, setRepeatStartDeg] = useState(0);
  const [repeatSpreadDeg, setRepeatSpreadDeg] = useState(360);

  const [activeNode, setActiveNode] = useState(null);
  const [penHover, setPenHover] = useState(null);
  const [liveXform, setLiveXform] = useState(null);
  const [snapGuides, setSnapGuides] = useState({ v: [], h: [] });

  const pointersRef = useRef(new Map());
  const pinchRef = useRef(null);
  const actionRef = useRef(null);
  const arrangementRef = useRef(null);
  const sbTouchedRef = useRef(new Set());
  const sbLastPtRef = useRef(null);

  const safeZoom = Math.max(1, zoom || 1);
  const u = 1 / safeZoom;

  const arrangement = useMemo(() => {
    if (tool !== 'shapebuilder') return null;
    return createShapeArrangement(objects);
  }, [tool, objects]);

  useEffect(() => {
    arrangementRef.current = arrangement;
    setSbPreviewD('');
    sbTouchedRef.current.clear();
    sbLastPtRef.current = null;
  }, [arrangement]);

  const selSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const selectedObjs = useMemo(() => objects.filter((o) => selSet.has(o.id)), [objects, selSet]);
  const selBounds = useMemo(() => (selectedObjs.length ? getGroupBounds(selectedObjs) : null), [selectedObjs]);
  const primaryObj = selectedObjs[selectedObjs.length - 1] || null;
  const primaryContours = useMemo(() => getObjectContours(primaryObj), [primaryObj]);
  const activeContour = activeNode ? primaryContours[activeNode.cIdx] : null;
  const activeNodeObj = activeContour?.nodes?.[activeNode?.nIdx] || null;

  const isPenOpen = useMemo(() => {
    if (!primaryObj || primaryContours.length === 0) return false;
    const lastC = primaryContours[primaryContours.length - 1];
    return lastC && lastC.closed === false && lastC.nodes?.length >= 1;
  }, [primaryObj, primaryContours]);

  const repeatAngles = useMemo(
    () => computeRepeatAngles(repeatCount, repeatStartDeg, repeatSpreadDeg),
    [repeatCount, repeatStartDeg, repeatSpreadDeg]
  );

  useEffect(() => {
    if (selBounds) {
      setWDraft(String(Number(selBounds.width.toFixed(1))));
      setHDraft(String(Number(selBounds.height.toFixed(1))));
    } else {
      setWDraft('');
      setHDraft('');
    }
    setRotSliderDeg(0);
  }, [selBounds?.width, selBounds?.height, selectedIds.join(',')]);

  const commitObjects = (nextObjs, push = true) => {
    if (push) {
      setHistory((h) => ({ past: [...h.past.slice(-30), objects], future: [] }));
    }
    setObjects(nextObjs);
  };

  const handleUndo = () => {
    setHistory((h) => {
      if (h.past.length === 0) return h;
      const prev = h.past[h.past.length - 1];
      setObjects(prev);
      setSelectedIds([]);
      setActiveNode(null);
      return { past: h.past.slice(0, -1), future: [objects, ...h.future.slice(0, 30)] };
    });
  };

  const handleRedo = () => {
    setHistory((h) => {
      if (h.future.length === 0) return h;
      const next = h.future[0];
      setObjects(next);
      setSelectedIds([]);
      setActiveNode(null);
      return { past: [...h.past, objects], future: h.future.slice(1) };
    });
  };

  const clampPanVal = (nx, ny, z = safeZoom) => {
    if (z <= 1.01) return { x: 0, y: 0 };
    const maxX = ((boxW || 330) * z) / 2;
    const maxY = ((boxH || 330) * z) / 2;
    return { x: clamp(nx, -maxX, maxX), y: clamp(ny, -maxY, maxY) };
  };

  const clientToSvg = (clientX, clientY) => {
    const el = svgRef.current;
    if (!el) return { x: 50, y: 50 };
    if (el.getScreenCTM) {
      const ctm = el.getScreenCTM();
      if (ctm) {
        const pt = el.createSVGPoint();
        pt.x = clientX;
        pt.y = clientY;
        const r = pt.matrixTransform(ctm.inverse());
        return { x: r.x, y: r.y };
      }
    }
    const rect = el.getBoundingClientRect();
    const minD = Math.min(rect.width, rect.height) || 1;
    return {
      x: ((clientX - rect.left - (rect.width - minD) / 2) / minD) * 100,
      y: ((clientY - rect.top - (rect.height - minD) / 2) / minD) * 100
    };
  };

  const snapPoint = (x, y, peerNodes = null) => {
    if (!snapOn) return { x, y, v: [], h: [] };
    const thresh = 1.8 * u;
    let sx = x, sy = y, bestDx = thresh, bestDy = thresh;
    const v = [], h = [];
    const xRefs = [{ pos: 50, kind: 'center' }, { pos: 0, kind: 'edge' }, { pos: 100, kind: 'edge' }];
    const yRefs = [{ pos: 50, kind: 'center' }, { pos: 0, kind: 'edge' }, { pos: 100, kind: 'edge' }];
    if (Array.isArray(peerNodes)) {
      for (const pn of peerNodes) {
        xRefs.push({ pos: pn.x, kind: 'obj' });
        yRefs.push({ pos: pn.y, kind: 'obj' });
      }
    }
    for (const ref of xRefs) {
      const d = Math.abs(ref.pos - x);
      if (d < bestDx) { bestDx = d; sx = ref.pos; v.length = 0; v.push(ref); }
    }
    for (const ref of yRefs) {
      const d = Math.abs(ref.pos - y);
      if (d < bestDy) { bestDy = d; sy = ref.pos; h.length = 0; h.push(ref); }
    }
    if (gridOn) {
      if (v.length === 0 && Math.abs(x - Math.round(x / 5) * 5) < 1.2 * u) sx = Math.round(x / 5) * 5;
      if (h.length === 0 && Math.abs(y - Math.round(y / 5) * 5) < 1.2 * u) sy = Math.round(y / 5) * 5;
    }
    return { x: sx, y: sy, v, h };
  };

  const computeObjectSnap = (rawDx, rawDy, b0, otherBounds) => {
    if (!snapOn) return { dx: rawDx, dy: rawDy, v: [], h: [] };
    const thresh = 2.0 * u;
    const xRefs = [{ pos: 50, kind: 'center' }, { pos: 0, kind: 'edge' }, { pos: 100, kind: 'edge' }, { pos: 4, kind: 'edge' }, { pos: 96, kind: 'edge' }];
    const yRefs = [{ pos: 50, kind: 'center' }, { pos: 0, kind: 'edge' }, { pos: 100, kind: 'edge' }, { pos: 4, kind: 'edge' }, { pos: 96, kind: 'edge' }];
    for (const ob of otherBounds) {
      xRefs.push({ pos: ob.cx, kind: 'obj' }, { pos: ob.minX, kind: 'obj' }, { pos: ob.maxX, kind: 'obj' });
      yRefs.push({ pos: ob.cy, kind: 'obj' }, { pos: ob.minY, kind: 'obj' }, { pos: ob.maxY, kind: 'obj' });
    }
    const curCx = b0.cx + rawDx, curMinX = b0.minX + rawDx, curMaxX = b0.maxX + rawDx;
    let bestDx = rawDx, bestDistX = thresh;
    const vLines = [];
    for (const ref of xRefs) {
      for (const edge of [curCx, curMinX, curMaxX]) {
        const d = Math.abs(ref.pos - edge);
        if (d < bestDistX) { bestDistX = d; bestDx = rawDx + (ref.pos - edge); vLines.length = 0; vLines.push(ref); }
      }
    }
    const curCy = b0.cy + rawDy, curMinY = b0.minY + rawDy, curMaxY = b0.maxY + rawDy;
    let bestDy = rawDy, bestDistY = thresh;
    const hLines = [];
    for (const ref of yRefs) {
      for (const edge of [curCy, curMinY, curMaxY]) {
        const d = Math.abs(ref.pos - edge);
        if (d < bestDistY) { bestDistY = d; bestDy = rawDy + (ref.pos - edge); hLines.length = 0; hLines.push(ref); }
      }
    }
    return { dx: bestDx, dy: bestDy, v: vLines, h: hLines };
  };

  const applyTransformMatrix = (dx, dy, sx, sy, rot, ax, ay) => {
    const rad = (rot * Math.PI) / 180;
    const cos = Math.cos(rad), sin = Math.sin(rad);
    const xformFn = (x, y) => {
      const rx = (x - ax) * sx, ry = (y - ay) * sy;
      return { x: ax + dx + rx * cos - ry * sin, y: ay + dy + rx * sin + ry * cos };
    };
    commitObjects(objects.map((o) => (selSet.has(o.id) ? transformObject(o, xformFn) : o)));
  };

  const handleCanvasDown = (e) => {
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    setLayersOpen(false);

    if (pointersRef.current.size === 2) {
      actionRef.current = null;
      setLiveXform(null);
      setSnapGuides({ v: [], h: [] });
      const pts = Array.from(pointersRef.current.values());
      const dist0 = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y) || 1;
      pinchRef.current = {
        dist0,
        midX0: (pts[0].x + pts[1].x) / 2,
        midY0: (pts[0].y + pts[1].y) / 2,
        origZoom: safeZoom,
        origPanX: pan?.x || 0,
        origPanY: pan?.y || 0
      };
      return;
    }
    if (pointersRef.current.size > 2) return;

    const raw = clientToSvg(e.clientX, e.clientY);

    if (subTool === 'symmetry' && selectedObjs.length > 0) {
      const mHitR = Math.max(3.6, 9.5 * u);
      if (symTab === 'mirror') {
        const rad = (mirrorAxis.deg * Math.PI) / 180;
        const ux = Math.sin(rad), uy = Math.cos(rad), arm = 24 * u;
        const h1 = { x: mirrorAxis.px + ux * arm, y: mirrorAxis.py + uy * arm };
        const h2 = { x: mirrorAxis.px - ux * arm, y: mirrorAxis.py - uy * arm };
        if (Math.hypot(h1.x - raw.x, h1.y - raw.y) < mHitR) { actionRef.current = { type: 'mirror-rot', sign: 1 }; return; }
        if (Math.hypot(h2.x - raw.x, h2.y - raw.y) < mHitR) { actionRef.current = { type: 'mirror-rot', sign: -1 }; return; }
        const lineDist = Math.abs((raw.x - mirrorAxis.px) * -uy + (raw.y - mirrorAxis.py) * ux);
        if (Math.hypot(mirrorAxis.px - raw.x, mirrorAxis.py - raw.y) < mHitR * 1.25 || lineDist < mHitR * 0.75) {
          actionRef.current = { type: 'mirror-move', startSvg: raw, px0: mirrorAxis.px, py0: mirrorAxis.py };
          return;
        }
      } else if (Math.hypot(mirrorAxis.px - raw.x, mirrorAxis.py - raw.y) < mHitR * 1.3) {
        actionRef.current = { type: 'mirror-move', startSvg: raw, px0: mirrorAxis.px, py0: mirrorAxis.py };
        return;
      }
    }

    if (tool === 'pan') {
      actionRef.current = { type: 'pan', startClient: { x: e.clientX, y: e.clientY }, origPan: { ...(pan || { x: 0, y: 0 }) } };
      return;
    }

    if (tool === 'shapebuilder') {
      const arr = arrangementRef.current;
      sbTouchedRef.current = new Set();
      sbLastPtRef.current = raw;
      if (arr) {
        for (const h of findFacesAlongSegment(arr, raw, raw)) sbTouchedRef.current.add(h.index);
        if (sbTouchedRef.current.size > 0) setSbPreviewD(previewSelectedFaces(arr, sbTouchedRef.current));
      }
      actionRef.current = { type: 'sb' };
      return;
    }

    if (tool === 'node') {
      const hitR = Math.max(2.6, 8 * u);
      if (primaryObj && primaryContours.length > 0 && !primaryObj.locked) {
        if (activeNode && primaryContours[activeNode.cIdx]?.nodes?.[activeNode.nIdx]) {
          const nd = primaryContours[activeNode.cIdx].nodes[activeNode.nIdx];
          if (!isZeroHandle(nd.inX, nd.inY) && Math.hypot(nd.x + nd.inX - raw.x, nd.y + nd.inY - raw.y) < hitR) {
            actionRef.current = { type: 'drag-handle', objId: primaryObj.id, cIdx: activeNode.cIdx, nIdx: activeNode.nIdx, which: 'in', snapObjs: objects, moved: false };
            return;
          }
          if (!isZeroHandle(nd.outX, nd.outY) && Math.hypot(nd.x + nd.outX - raw.x, nd.y + nd.outY - raw.y) < hitR) {
            actionRef.current = { type: 'drag-handle', objId: primaryObj.id, cIdx: activeNode.cIdx, nIdx: activeNode.nIdx, which: 'out', snapObjs: objects, moved: false };
            return;
          }
        }
        const collectPeers = (skipC, skipN) => {
          const peers = [];
          primaryContours.forEach((c, ci) => (c.nodes || []).forEach((n, ni) => { if (ci !== skipC || ni !== skipN) peers.push(n); }));
          return peers;
        };
        for (let cIdx = 0; cIdx < primaryContours.length; cIdx++) {
          const nodes = primaryContours[cIdx].nodes || [];
          for (let nIdx = 0; nIdx < nodes.length; nIdx++) {
            if (Math.hypot(nodes[nIdx].x - raw.x, nodes[nIdx].y - raw.y) < hitR) {
              setActiveNode({ cIdx, nIdx });
              actionRef.current = { type: 'drag-node', objId: primaryObj.id, cIdx, nIdx, peerNodes: collectPeers(cIdx, nIdx), snapObjs: objects, moved: false };
              return;
            }
          }
        }
        const closest = findClosestSegmentPoint(primaryContours, raw, hitR * 0.92);
        if (closest) {
          const { cIdx, segIdx: i, t } = closest;
          const contour = primaryContours[cIdx];
          const nodes = contour.nodes || [];
          const sp = splitBezierSegmentAtT(nodes[i], nodes[(i + 1) % nodes.length], t);
          const nextNodes = [...nodes];
          nextNodes[i] = sp.left;
          let newIdx = i + 1;
          if (i === nodes.length - 1 && contour.closed !== false) {
            nextNodes[0] = sp.right;
            nextNodes.push(sp.mid);
            newIdx = nextNodes.length - 1;
          } else {
            nextNodes[(i + 1) % nodes.length] = sp.right;
            nextNodes.splice(i + 1, 0, sp.mid);
          }
          const nextObjs = objects.map((o) => (o.id === primaryObj.id ? withContours(o, primaryContours.map((c, ci) => (ci === cIdx ? { ...c, nodes: nextNodes } : c))) : o));
          commitObjects(nextObjs);
          setActiveNode({ cIdx, nIdx: newIdx });
          actionRef.current = { type: 'drag-node', objId: primaryObj.id, cIdx, nIdx: newIdx, peerNodes: collectPeers(cIdx, newIdx), snapObjs: nextObjs, moved: false };
          return;
        }
      }
      const hitObj = hitTestObjects(objects, raw, Math.max(3.2, 8.5 * u));
      if (hitObj) { setSelectedIds([hitObj.id]); setActiveNode(null); }
      else setActiveNode(null);
      return;
    }

    if (tool === 'pen') {
      const peers = isPenOpen ? primaryContours[primaryContours.length - 1].nodes : null;
      const sp = snapPoint(raw.x, raw.y, peers);
      const hitR = Math.max(2.8, 7.5 * u);
      if (isPenOpen) {
        const cIdx = primaryContours.length - 1;
        const cNodes = primaryContours[cIdx].nodes;
        if (cNodes.length >= 3 && Math.hypot(cNodes[0].x - raw.x, cNodes[0].y - raw.y) < hitR) {
          const snapObjs = objects;
          const firstNode = cNodes[0];
          const hadOut = !isZeroHandle(firstNode.outX, firstNode.outY);
          const nextContours = primaryContours.map((c, ci) => (ci === cIdx ? { ...c, closed: true } : c));
          setObjects(objects.map((o) => (o.id === primaryObj.id ? { ...withContours(o, nextContours), fillOpacity: 0.85 } : o)));
          setPenHover(null);
          actionRef.current = { type: 'pen-close-curve', objId: primaryObj.id, cIdx, nIdx: 0, anchor: { x: firstNode.x, y: firstNode.y }, hadOut, snapObjs };
          return;
        }
        const nd = makeNode(sp.x, sp.y, 0, 0, 0, 0, 'corner');
        const nextContours = primaryContours.map((c, ci) => (ci === cIdx ? { ...c, nodes: [...c.nodes, nd] } : c));
        const snapObjs = objects;
        setObjects(objects.map((o) => (o.id === primaryObj.id ? withContours(o, nextContours) : o)));
        actionRef.current = { type: 'pen-curve', objId: primaryObj.id, cIdx, nIdx: cNodes.length, anchor: sp, snapObjs };
      } else {
        const newObj = {
          id: uid(), name: 'Pen Path', kind: 'bezier',
          contours: [{ closed: false, nodes: [makeNode(sp.x, sp.y, 0, 0, 0, 0, 'corner')] }],
          fillRule: 'evenodd', fill: activeColor, fillOpacity: 0, stroke: activeStroke, strokeWidth: 1.5, strokeDash: false, visible: true, locked: false
        };
        const snapObjs = objects;
        setObjects([...objects, newObj]);
        setSelectedIds([newObj.id]);
        actionRef.current = { type: 'pen-curve', objId: newObj.id, cIdx: 0, nIdx: 0, anchor: sp, snapObjs };
      }
      return;
    }

    if (tool === 'select') {
      const hitR = Math.max(3, 8 * u);
      if (selBounds) {
        const rotY = selBounds.minY - 8 * u;
        if (Math.hypot(selBounds.cx - raw.x, rotY - raw.y) < hitR) {
          actionRef.current = { type: 'rotate', ax: selBounds.cx, ay: selBounds.cy, startAng: Math.atan2(raw.y - selBounds.cy, raw.x - selBounds.cx) };
          return;
        }
        const corners = [
          { x: selBounds.minX, y: selBounds.minY, ax: selBounds.maxX, ay: selBounds.maxY },
          { x: selBounds.maxX, y: selBounds.minY, ax: selBounds.minX, ay: selBounds.maxY },
          { x: selBounds.minX, y: selBounds.maxY, ax: selBounds.maxX, ay: selBounds.minY },
          { x: selBounds.maxX, y: selBounds.maxY, ax: selBounds.minX, ay: selBounds.minY }
        ];
        for (const c of corners) {
          if (Math.hypot(c.x - raw.x, c.y - raw.y) < hitR) {
            actionRef.current = { type: 'scale', ax: c.ax, ay: c.ay, baseDist: Math.max(1.5, Math.hypot(c.x - c.ax, c.y - c.ay)) };
            return;
          }
        }
        if (Math.hypot(selBounds.maxX - raw.x, selBounds.cy - raw.y) < hitR) { actionRef.current = { type: 'stretch-x', side: 'e', ax: selBounds.minX, ay: selBounds.cy, baseW: Math.max(1.5, selBounds.width) }; return; }
        if (Math.hypot(selBounds.minX - raw.x, selBounds.cy - raw.y) < hitR) { actionRef.current = { type: 'stretch-x', side: 'w', ax: selBounds.maxX, ay: selBounds.cy, baseW: Math.max(1.5, selBounds.width) }; return; }
        if (Math.hypot(selBounds.cx - raw.x, selBounds.maxY - raw.y) < hitR) { actionRef.current = { type: 'stretch-y', side: 's', ax: selBounds.cx, ay: selBounds.minY, baseH: Math.max(1.5, selBounds.height) }; return; }
        if (Math.hypot(selBounds.cx - raw.x, selBounds.minY - raw.y) < hitR) { actionRef.current = { type: 'stretch-y', side: 'n', ax: selBounds.cx, ay: selBounds.maxY, baseH: Math.max(1.5, selBounds.height) }; return; }
      }

      const hit = hitTestObjects(objects, raw, Math.max(3.4, 9 * u));
      const boxPad = 1.8 * u;
      const insideSelBox = Boolean(selBounds && raw.x >= selBounds.minX - boxPad && raw.x <= selBounds.maxX + boxPad && raw.y >= selBounds.minY - boxPad && raw.y <= selBounds.maxY + boxPad);

      if (hit || insideSelBox) {
        let nextSel = selectedIds;
        if (hit) {
          if (multiSelect || e.shiftKey) {
            nextSel = selSet.has(hit.id) ? selectedIds : [...selectedIds, hit.id];
            setSelectedIds(nextSel);
          } else if (!selSet.has(hit.id)) {
            nextSel = [hit.id];
            setSelectedIds(nextSel);
          }
        }
        const nextSet = new Set(nextSel);
        const b0 = getGroupBounds(objects.filter((o) => nextSet.has(o.id)));
        const otherBounds = objects.filter((o) => !nextSet.has(o.id) && o.visible !== false).map(getObjectBounds);
        actionRef.current = { type: 'move', startClient: { x: e.clientX, y: e.clientY }, hasDragged: false, startSvg: raw, b0, otherBounds };
      } else {
        actionRef.current = { type: 'empty-pan', startClient: { x: e.clientX, y: e.clientY }, origPan: { ...(pan || { x: 0, y: 0 }) }, hasDragged: false };
      }
    }
  };

  const handleCanvasMove = (e) => {
    if (pointersRef.current.has(e.pointerId)) {
      pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    }
    if (pointersRef.current.size === 2 && pinchRef.current) {
      const pts = Array.from(pointersRef.current.values());
      const dist1 = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      const g = pinchRef.current;
      const rawZ = g.origZoom * (dist1 / g.dist0);
      const nextZ = rawZ <= 1.02 ? 1 : Number(clamp(rawZ, 1, 100).toFixed(2));
      const midX1 = (pts[0].x + pts[1].x) / 2, midY1 = (pts[0].y + pts[1].y) / 2;
      setZoom?.(nextZ);
      setPan?.(nextZ === 1 ? { x: 0, y: 0 } : clampPanVal(g.origPanX + (midX1 - g.midX0), g.origPanY + (midY1 - g.midY0), nextZ));
      return;
    }

    const raw = clientToSvg(e.clientX, e.clientY);
    if (tool === 'pen' && isPenOpen && !actionRef.current) {
      const cNodes = primaryContours[primaryContours.length - 1].nodes;
      const hitR = Math.max(2.8, 7.5 * u);
      if (cNodes.length >= 3 && Math.hypot(cNodes[0].x - raw.x, cNodes[0].y - raw.y) < hitR) {
        setPenHover({ x: cNodes[0].x, y: cNodes[0].y, closingSnap: true });
      } else {
        const sp = snapPoint(raw.x, raw.y, cNodes);
        setPenHover({ x: sp.x, y: sp.y, closingSnap: false });
      }
    }

    const act = actionRef.current;
    if (!act) return;

    if (act.type === 'mirror-move') {
      let nx = act.px0 + (raw.x - act.startSvg.x);
      let ny = act.py0 + (raw.y - act.startSvg.y);
      const v = [], h = [];
      if (snapOn) {
        const thresh = 2.0 * u;
        const xCands = [{ pos: 50, kind: 'center' }], yCands = [{ pos: 50, kind: 'center' }];
        if (selBounds) {
          xCands.push({ pos: selBounds.minX, kind: 'obj' }, { pos: selBounds.cx, kind: 'obj' }, { pos: selBounds.maxX, kind: 'obj' });
          yCands.push({ pos: selBounds.minY, kind: 'obj' }, { pos: selBounds.cy, kind: 'obj' }, { pos: selBounds.maxY, kind: 'obj' });
        }
        for (const r of xCands) { if (Math.abs(nx - r.pos) < thresh) { nx = r.pos; v.push(r); break; } }
        for (const r of yCands) { if (Math.abs(ny - r.pos) < thresh) { ny = r.pos; h.push(r); break; } }
      }
      setSnapGuides({ v, h });
      setMirrorAxis((m) => ({ ...m, px: f(nx), py: f(ny) }));
      return;
    }

    if (act.type === 'mirror-rot') {
      const dx = (raw.x - mirrorAxis.px) * act.sign, dy = (raw.y - mirrorAxis.py) * act.sign;
      if (Math.hypot(dx, dy) > 1.2) {
        let deg = (Math.atan2(dx, dy) * 180) / Math.PI;
        if (snapOn) { const sA = Math.round(deg / 15) * 15; if (Math.abs(deg - sA) < 4.5) deg = sA; }
        setMirrorAxis((m) => ({ ...m, deg: Number(deg.toFixed(1)) }));
      }
      return;
    }

    if (act.type === 'pan' || act.type === 'empty-pan') {
      if (act.type === 'empty-pan' && !act.hasDragged) {
        if (Math.hypot(e.clientX - act.startClient.x, e.clientY - act.startClient.y) < 4) return;
        act.hasDragged = true;
      }
      setPan?.(clampPanVal(act.origPan.x + (e.clientX - act.startClient.x), act.origPan.y + (e.clientY - act.startClient.y), safeZoom));
      return;
    }

    if (act.type === 'sb') {
      const arr = arrangementRef.current;
      if (!arr) return;
      const hits = findFacesAlongSegment(arr, sbLastPtRef.current || raw, raw);
      sbLastPtRef.current = raw;
      let changed = false;
      for (const h of hits) { if (!sbTouchedRef.current.has(h.index)) { sbTouchedRef.current.add(h.index); changed = true; } }
      if (changed) setSbPreviewD(previewSelectedFaces(arr, sbTouchedRef.current));
      return;
    }

    if (act.type === 'move') {
      if (!act.hasDragged) {
        if (Math.hypot(e.clientX - act.startClient.x, e.clientY - act.startClient.y) < 3) return;
        act.hasDragged = true;
      }
      const sn = computeObjectSnap(raw.x - act.startSvg.x, raw.y - act.startSvg.y, act.b0, act.otherBounds);
      setSnapGuides({ v: sn.v, h: sn.h });
      setLiveXform({ dx: sn.dx, dy: sn.dy, sx: 1, sy: 1, rot: 0, ax: act.b0.cx, ay: act.b0.cy });
      return;
    }

    if (act.type === 'scale') {
      const s = clamp(Math.max(1.5, Math.hypot(raw.x - act.ax, raw.y - act.ay)) / act.baseDist, 0.08, 8);
      setLiveXform({ dx: 0, dy: 0, sx: s, sy: s, rot: 0, ax: act.ax, ay: act.ay });
      return;
    }

    if (act.type === 'stretch-x') {
      const sx = clamp((act.side === 'w' ? act.ax - raw.x : raw.x - act.ax) / act.baseW, 0.08, 8);
      setLiveXform({ dx: 0, dy: 0, sx, sy: 1, rot: 0, ax: act.ax, ay: act.ay });
      return;
    }

    if (act.type === 'stretch-y') {
      const sy = clamp((act.side === 'n' ? act.ay - raw.y : raw.y - act.ay) / act.baseH, 0.08, 8);
      setLiveXform({ dx: 0, dy: 0, sx: 1, sy, rot: 0, ax: act.ax, ay: act.ay });
      return;
    }

    if (act.type === 'rotate') {
      let deg = ((Math.atan2(raw.y - act.ay, raw.x - act.ax) - act.startAng) * 180) / Math.PI;
      if (snapOn) { const sA = Math.round(deg / 15) * 15; if (Math.abs(deg - sA) < 4) deg = sA; }
      setLiveXform({ dx: 0, dy: 0, sx: 1, sy: 1, rot: deg, ax: act.ax, ay: act.ay });
      return;
    }

    if (act.type === 'pen-curve' || act.type === 'pen-close-curve') {
      const rawDx = raw.x - act.anchor.x, rawDy = raw.y - act.anchor.y;
      if (Math.hypot(rawDx, rawDy) > 1.4 * u) {
        const snapped = snapOn ? snapHandleVector(rawDx, rawDy, 45, 6) : { dx: rawDx, dy: rawDy };
        setObjects((prev) =>
          prev.map((o) => o.id !== act.objId ? o : withContours(o, getObjectContours(o).map((c, ci) => ci !== act.cIdx ? c : {
            ...c,
            nodes: c.nodes.map((nd, ni) => ni !== act.nIdx ? nd : (act.type === 'pen-close-curve' && act.hadOut)
              ? { ...nd, inX: -snapped.dx, inY: -snapped.dy, mode: 'broken' }
              : { ...nd, inX: -snapped.dx, inY: -snapped.dy, outX: snapped.dx, outY: snapped.dy, mode: 'smooth' })
          })))
        );
      }
      return;
    }

    if (act.type === 'drag-node') {
      act.moved = true;
      const sp = snapPoint(raw.x, raw.y, act.peerNodes);
      setSnapGuides({ v: sp.v, h: sp.h });
      setObjects((prev) =>
        prev.map((o) => o.id !== act.objId ? o : withContours(o, getObjectContours(o).map((c, ci) => ci !== act.cIdx ? c : {
          ...c, nodes: c.nodes.map((nd, ni) => (ni === act.nIdx ? { ...nd, x: sp.x, y: sp.y } : nd))
        })))
      );
      return;
    }

    if (act.type === 'drag-handle') {
      act.moved = true;
      setObjects((prev) =>
        prev.map((o) => o.id !== act.objId ? o : withContours(o, getObjectContours(o).map((c, ci) => ci !== act.cIdx ? c : {
          ...c,
          nodes: c.nodes.map((nd, ni) => {
            if (ni !== act.nIdx) return nd;
            const snapped = snapOn ? snapHandleVector(raw.x - nd.x, raw.y - nd.y, 45, 6) : { dx: raw.x - nd.x, dy: raw.y - nd.y };
            const hx = snapped.dx, hy = snapped.dy;
            if (act.which === 'out') {
              if (nd.mode === 'smooth') {
                const len = Math.hypot(nd.inX, nd.inY) || Math.hypot(hx, hy) || 1, cl = Math.hypot(hx, hy) || 1;
                return { ...nd, outX: hx, outY: hy, inX: -(hx / cl) * len, inY: -(hy / cl) * len };
              }
              return { ...nd, outX: hx, outY: hy };
            }
            if (nd.mode === 'smooth') {
              const len = Math.hypot(nd.outX, nd.outY) || Math.hypot(hx, hy) || 1, cl = Math.hypot(hx, hy) || 1;
              return { ...nd, inX: hx, inY: hy, outX: -(hx / cl) * len, outY: -(hy / cl) * len };
            }
            return { ...nd, inX: hx, inY: hy };
          })
        })))
      );
    }
  };

  const handleCanvasUp = (e) => {
    pointersRef.current.delete(e.pointerId);
    if (pointersRef.current.size < 2) pinchRef.current = null;
    const act = actionRef.current;
    actionRef.current = null;
    setSnapGuides({ v: [], h: [] });
    sbLastPtRef.current = null;

    if (liveXform) {
      const { dx, dy, sx, sy, rot, ax, ay } = liveXform;
      setLiveXform(null);
      if (Math.abs(dx) > 0.08 || Math.abs(dy) > 0.08 || Math.abs(sx - 1) > 0.008 || Math.abs(sy - 1) > 0.008 || Math.abs(rot) > 0.15) {
        applyTransformMatrix(dx, dy, sx, sy, rot, ax, ay);
      }
    }

    if (!act) return;
    if (act.type === 'empty-pan' && !act.hasDragged && !multiSelect) { setSelectedIds([]); return; }
    if (act.type === 'sb') {
      if (sbTouchedRef.current.size > 0 && arrangementRef.current) {
        commitObjects(applyShapeBuilder({ allObjects: objects, arrangement: arrangementRef.current, selectedIndices: sbTouchedRef.current, mode: sbMode }));
      }
      setSbPreviewD('');
      sbTouchedRef.current.clear();
      return;
    }
    if (act.type === 'pen-curve' || act.type === 'pen-close-curve' || ((act.type === 'drag-node' || act.type === 'drag-handle') && act.moved)) {
      if (act.snapObjs) setHistory((h) => ({ past: [...h.past.slice(-30), act.snapObjs], future: [] }));
    }
  };

  const handleAddShape = (kind) => {
    const jitter = (objects.length % 4) * 3 - 4.5;
    const obj = makeObjFromPrim(kind, 50 + jitter, 50 + jitter, activeColor, activeStroke, { sides: shapeSides, innerPct: shapeInnerPct, cornerRadius: shapeCornerR });
    commitObjects([...objects, obj]);
    setSelectedIds([obj.id]);
    setTool('select');
    setSubTool(null);
  };

  const handleDeleteSelected = () => {
    if (selectedIds.length === 0) return;
    commitObjects(objects.filter((o) => !selSet.has(o.id)));
    setSelectedIds([]);
    setActiveNode(null);
    setSubTool(null);
  };

  const handleDuplicateSelected = () => {
    if (selectedIds.length === 0) return;
    const copies = selectedObjs.map((o) => ({ ...transformObject(o, (x, y) => ({ x: x + 6, y: y + 6 })), id: uid(), name: `${o.name || 'Shape'} Copy` }));
    commitObjects([...objects, ...copies]);
    setSelectedIds(copies.map((c) => c.id));
  };

  const handleRunBool = (op) => {
    if (selectedIds.length < 2) return;
    commitObjects(runQuickBoolean(objects, selectedIds, op));
    setSelectedIds([]);
    setActiveNode(null);
  };

  const handleCompoundCombine = () => {
    if (selectedIds.length < 2) return;
    const objMap = new Map(objects.map((o) => [o.id, o]));
    const targets = selectedIds.map((id) => objMap.get(id)).filter(Boolean);
    if (targets.length < 2) return;
    const compound = combineObjectsToCompound(targets, uid);
    const firstIdx = objects.findIndex((o) => selSet.has(o.id));
    const next = objects.filter((o) => !selSet.has(o.id));
    next.splice(Math.max(0, firstIdx), 0, compound);
    commitObjects(next);
    setSelectedIds([compound.id]);
    showToast('Combined as compound path', 'success');
  };

  const handleAlignCanvas = (axis, edge) => {
    if (selectedIds.length === 0 || !selBounds) return;
    const pad = 4;
    const dx = axis === 'x' ? (edge === 'start' ? pad - selBounds.minX : edge === 'end' ? 100 - pad - selBounds.maxX : 50 - selBounds.cx) : 0;
    const dy = axis === 'y' ? (edge === 'start' ? pad - selBounds.minY : edge === 'end' ? 100 - pad - selBounds.maxY : 50 - selBounds.cy) : 0;
    if (Math.abs(dx) < 0.05 && Math.abs(dy) < 0.05) return;
    commitObjects(objects.map((o) => (selSet.has(o.id) ? transformObject(o, (x, y) => ({ x: x + dx, y: y + dy })) : o)));
  };

  const handleAlignSelection = (axis, edge) => {
    if (selectedIds.length < 2 || !selBounds) return;
    commitObjects(objects.map((o) => {
      if (!selSet.has(o.id)) return o;
      const b = getObjectBounds(o);
      const dx = axis === 'x' ? (edge === 'start' ? selBounds.minX - b.minX : edge === 'end' ? selBounds.maxX - b.maxX : selBounds.cx - b.cx) : 0;
      const dy = axis === 'y' ? (edge === 'start' ? selBounds.minY - b.minY : edge === 'end' ? selBounds.maxY - b.maxY : selBounds.cy - b.cy) : 0;
      return Math.abs(dx) > 0.02 || Math.abs(dy) > 0.02 ? transformObject(o, (x, y) => ({ x: x + dx, y: y + dy })) : o;
    }));
  };

  const handleDistributeSelection = (axis) => {
    if (selectedIds.length < 3) return;
    const items = selectedObjs.map((o) => ({ id: o.id, b: getObjectBounds(o) })).sort((a, b) => (axis === 'x' ? a.b.cx - b.b.cx : a.b.cy - b.b.cy));
    const span = axis === 'x' ? items[items.length - 1].b.cx - items[0].b.cx : items[items.length - 1].b.cy - items[0].b.cy;
    if (span < 0.2) return;
    const deltaMap = new Map();
    for (let i = 1; i < items.length - 1; i++) {
      const target = (axis === 'x' ? items[0].b.cx : items[0].b.cy) + (span * i) / (items.length - 1);
      deltaMap.set(items[i].id, target - (axis === 'x' ? items[i].b.cx : items[i].b.cy));
    }
    commitObjects(objects.map((o) => {
      const d = deltaMap.get(o.id);
      return !d || Math.abs(d) < 0.02 ? o : transformObject(o, (x, y) => (axis === 'x' ? { x: x + d, y } : { x, y: y + d }));
    }));
  };

  const nudgeSelected = (dx, dy) => {
    if (selectedIds.length === 0) return;
    commitObjects(objects.map((o) => (selSet.has(o.id) ? transformObject(o, (x, y) => ({ x: x + dx, y: y + dy })) : o)));
  };

  const applyExactDimensions = (nextWVal, nextHVal, changedAxis) => {
    if (!selBounds) return;
    const nw = parseFloat(nextWVal), nh = parseFloat(nextHVal);
    if (!Number.isFinite(nw) || !Number.isFinite(nh) || nw < 2 || nh < 2) return;
    let sx = nw / selBounds.width, sy = nh / selBounds.height;
    if (lockRatio) { if (changedAxis === 'w') sy = sx; else sx = sy; }
    applyTransformMatrix(0, 0, clamp(sx, 0.05, 10), clamp(sy, 0.05, 10), 0, selBounds.cx, selBounds.cy);
  };

  const commitSliderRotation = () => {
    if (!selBounds || Math.abs(rotSliderDeg) < 0.2) { setLiveXform(null); setRotSliderDeg(0); return; }
    applyTransformMatrix(0, 0, 1, 1, rotSliderDeg, selBounds.cx, selBounds.cy);
    setLiveXform(null);
    setRotSliderDeg(0);
  };

  const handleOffsetSelected = (delta) => selectedIds.length && commitObjects(objects.map((o) => (selSet.has(o.id) ? offsetObjectContours(o, delta) : o)));
  const handleRoundAllCorners = () => { if (!selectedIds.length) return; commitObjects(objects.map((o) => (selSet.has(o.id) ? roundAllCornersObject(o, nodeRoundR) : o))); setActiveNode(null); showToast('Rounded all corners', 'success'); };
  const handleOutlineStroke = () => { if (!selectedIds.length) return; commitObjects(objects.map((o) => (selSet.has(o.id) ? outlineStrokeObject(o) : o))); showToast('Converted stroke to shape', 'success'); };
  const handleSimplifySelected = () => { if (!selectedIds.length) return; commitObjects(objects.map((o) => (selSet.has(o.id) ? simplifyObjectContours(o, 0.65) : o))); setActiveNode(null); showToast('Path simplified', 'success'); };
  const handleJoinEnds = () => { if (!selectedIds.length) return; commitObjects(objects.map((o) => (selSet.has(o.id) ? joinOpenContoursObject(o) : o))); showToast('Joined open endpoints', 'success'); };

  const handleSplitParts = () => {
    if (selectedIds.length === 0) return;
    let didSplit = false;
    const next = [], nextSel = [];
    for (const o of objects) {
      if (selSet.has(o.id) && getObjectContours(o).length > 1) {
        const parts = splitObjectContours(o, uid);
        next.push(...parts);
        parts.forEach((p) => nextSel.push(p.id));
        didSplit = true;
      } else {
        next.push(o);
        if (selSet.has(o.id)) nextSel.push(o.id);
      }
    }
    if (!didSplit) { showToast('Already a single part', 'info'); return; }
    commitObjects(next);
    setSelectedIds(nextSel);
    setActiveNode(null);
  };

  const handleMirrorCopyAxis = () => {
    if (selectedIds.length === 0) return;
    const copies = selectedObjs.map((o) => createMirrorCopyAtAxis(o, mirrorAxis.px, mirrorAxis.py, mirrorAxis.deg, uid));
    commitObjects([...objects, ...copies]);
    setSelectedIds(copies.map((c) => c.id));
  };

  const handleMirrorFlipAcross = () => {
    if (selectedIds.length === 0) return;
    commitObjects(objects.map((o) => (selSet.has(o.id) ? transformObject(o, (x, y) => reflectPointAcrossAxis(x, y, mirrorAxis.px, mirrorAxis.py, mirrorAxis.deg)) : o)));
  };

  const handleMirrorWeld = () => {
    if (selectedObjs.length === 0) return;
    let nextObjs = [...objects];
    const nextSel = [];
    for (const orig of selectedObjs) {
      const mir = createMirrorCopyAtAxis(orig, mirrorAxis.px, mirrorAxis.py, mirrorAxis.deg, uid);
      if (isObjectClosed(orig) && isObjectClosed(mir)) {
        const idx = nextObjs.findIndex((o) => o.id === orig.id);
        const tempList = [...nextObjs];
        tempList.splice(idx + 1, 0, mir);
        const unioned = runQuickBoolean(tempList, [orig.id, mir.id], 'union');
        if (unioned.length < tempList.length) {
          nextObjs = unioned;
          if (nextObjs[idx]) nextSel.push(nextObjs[idx].id);
          continue;
        }
      }
      nextObjs.push(mir);
      nextSel.push(orig.id, mir.id);
    }
    commitObjects(nextObjs);
    if (nextSel.length > 0) setSelectedIds(nextSel);
    showToast('Mirror welded!', 'success');
  };

  const handleApplyRepeat = (weld = false) => {
    if (selectedObjs.length === 0 || repeatAngles.length === 0) return;
    if (!weld) {
      const allNew = [];
      for (const o of selectedObjs) allNew.push(...createRadialRepeatAngles(o, repeatAngles, mirrorAxis.px, mirrorAxis.py, uid));
      commitObjects([...objects, ...allNew]);
      setSelectedIds([...selectedIds, ...allNew.map((x) => x.id)]);
      showToast(`Added ${allNew.length} copy(s)`, 'success');
      return;
    }
    let nextObjs = [...objects];
    const nextSel = [];
    for (const orig of selectedObjs) {
      const copies = createRadialRepeatAngles(orig, repeatAngles, mirrorAxis.px, mirrorAxis.py, uid);
      if (isObjectClosed(orig)) {
        const idx = nextObjs.findIndex((o) => o.id === orig.id);
        const tempList = [...nextObjs];
        tempList.splice(idx + 1, 0, ...copies);
        const unioned = runQuickBoolean(tempList, [orig.id, ...copies.map((c) => c.id)], 'union');
        if (unioned.length < tempList.length) {
          nextObjs = unioned;
          if (nextObjs[idx]) nextSel.push(nextObjs[idx].id);
          continue;
        }
      }
      nextObjs.push(...copies);
      nextSel.push(orig.id, ...copies.map((c) => c.id));
    }
    commitObjects(nextObjs);
    if (nextSel.length > 0) setSelectedIds(nextSel);
    showToast('Copies welded!', 'success');
  };

  const handleSvgFile = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const imported = parseSvgToObjects(String(reader.result || ''), activeColor, activeStroke, uid);
      if (imported.length === 0) { showToast('No vector paths found in SVG', 'error'); return; }
      commitObjects([...objects, ...imported]);
      setSelectedIds(imported.map((o) => o.id));
      setTool('select'); setSubTool(null);
      showToast(`Imported ${imported.length} path(s)`, 'success');
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleImportSvgText = () => {
    const imported = parseSvgToObjects(svgDraft, activeColor, activeStroke, uid);
    if (imported.length === 0) { showToast('Invalid SVG or path data', 'error'); return; }
    commitObjects([...objects, ...imported]);
    setSelectedIds(imported.map((o) => o.id));
    setSvgDraft(''); setTool('select'); setSubTool(null);
    showToast(`Imported ${imported.length} path(s)`, 'success');
  };

  const handleCopySvg = async () => {
    try { await navigator.clipboard.writeText(exportObjectsToSvg(objects)); showToast('SVG code copied!', 'success'); }
    catch { showToast('Clipboard permission denied', 'error'); }
  };

  const handleDownloadSvg = () => {
    const blob = new Blob([exportObjectsToSvg(objects)], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${(shapeName.trim() || 'vector-shape').replace(/\s+/g, '_')}.svg`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 800);
    showToast('SVG downloaded', 'success');
  };

  const moveObjectOrder = (id, dir) => {
    const idx = objects.findIndex((o) => o.id === id);
    const swapIdx = dir === 'up' ? idx + 1 : idx - 1;
    if (idx < 0 || swapIdx < 0 || swapIdx >= objects.length) return;
    const next = [...objects];
    [next[idx], next[swapIdx]] = [next[swapIdx], next[idx]];
    commitObjects(next);
  };

  const patchActiveNodeAction = (action) => {
    if (!primaryObj || !activeNode || !activeContour) return;
    const { cIdx, nIdx } = activeNode;
    const nodes = activeContour.nodes;
    let nextNodes = nodes, nextActive = activeNode;
    if (action === 'smooth') nextNodes = nodes.map((n, i) => (i === nIdx ? computeSmoothHandlesForNode(nodes, i, activeContour.closed !== false) : n));
    else if (action === 'broken') nextNodes = nodes.map((n, i) => (i === nIdx ? { ...n, mode: 'broken' } : n));
    else if (action === 'sharp') nextNodes = nodes.map((n, i) => (i === nIdx ? { ...n, inX: 0, inY: 0, outX: 0, outY: 0, mode: 'corner' } : n));
    else if (action === 'round') nextNodes = roundCornerNode(nodes, nIdx, activeContour.closed !== false, nodeRoundR);
    else if (action === 'delete') { nextNodes = nodes.filter((_, i) => i !== nIdx); nextActive = null; }
    const nextContours = primaryContours.map((c, ci) => (ci === cIdx ? { ...c, nodes: nextNodes } : c)).filter((c) => (c.nodes?.length || 0) >= (c.closed !== false ? 2 : 1));
    commitObjects(nextContours.length > 0 ? objects.map((o) => (o.id === primaryObj.id ? withContours(o, nextContours) : o)) : objects.filter((o) => o.id !== primaryObj.id));
    setActiveNode(nextActive);
  };

  const handleUndoPenPoint = () => {
    if (!primaryObj || !isPenOpen) return;
    const cIdx = primaryContours.length - 1;
    const nodes = primaryContours[cIdx].nodes;
    if (nodes.length <= 1) {
      const rest = primaryContours.slice(0, -1);
      commitObjects(rest.length > 0 ? objects.map((o) => (o.id === primaryObj.id ? withContours(o, rest) : o)) : objects.filter((o) => o.id !== primaryObj.id));
      if (rest.length === 0) setSelectedIds([]);
      setPenHover(null);
      return;
    }
    commitObjects(objects.map((o) => (o.id === primaryObj.id ? withContours(o, primaryContours.map((c, ci) => (ci === cIdx ? { ...c, nodes: c.nodes.slice(0, -1) } : c))) : o)));
  };

  const handleClosePenContour = () => {
    if (!primaryObj || !isPenOpen) return;
    const cIdx = primaryContours.length - 1;
    commitObjects(objects.map((o) => (o.id === primaryObj.id ? { ...withContours(o, primaryContours.map((c, ci) => (ci === cIdx ? { ...c, closed: true } : c))), fillOpacity: 0.85 } : o)));
    setPenHover(null);
  };

  const handleFinishPenOpen = () => { setPenHover(null); setSelectedIds([]); setTool('select'); };

  const handleFinish = (saveToLib = false) => {
    const vis = objects.filter((o) => o.visible !== false);
    if (vis.length === 0) { showToast('Add a shape first', 'info'); return; }
    const ref = primaryObj || vis[vis.length - 1];
    const label = shapeName.trim() || ref.name || 'Vector Shape';

    if (exportMode === 'multicolor' && vis.length > 1) {
      const { objects: normVis } = normalizeObjectsToViewBox(vis, 6);
      const layers = normVis.map((o) => {
        const d = getObjectPathD(o);
        return d ? { d, fill: o.fill || activeColor, fillOpacity: o.fillOpacity ?? 1, fillRule: o.fillRule || 'evenodd', stroke: o.stroke || '#ffffff', strokeWidth: o.strokeWidth ?? 0, strokeDash: Boolean(o.strokeDash) } : null;
      }).filter(Boolean);
      if (layers.length === 0) { showToast('Unable to build shape', 'error'); return; }
      const payload = { customShape: { d: layers.map((l) => l.d).join(' '), layers, multiColor: true, fillRule: 'evenodd', fillOpacity: 1 }, color: ref.fill || activeColor, label };
      if (saveToLib) onSaveAndAdd?.(payload); else onAddToCanvas?.(payload);
      return;
    }

    const closedVis = vis.filter((o) => isObjectClosed(o)), openVis = vis.filter((o) => !isObjectClosed(o));
    const mergedClosed = closedVis.length > 1 ? runQuickBoolean(closedVis, closedVis.map((o) => o.id), 'union') : closedVis;
    const { objects: normObjs } = normalizeObjectsToViewBox([...mergedClosed, ...openVis], 6);
    const combinedD = normObjs.map(getObjectPathD).filter(Boolean).join(' ');
    if (!combinedD) { showToast('Unable to build shape', 'error'); return; }

    const normRef = normObjs[normObjs.length - 1] || ref;
    const onlyOpen = mergedClosed.length === 0 && openVis.length > 0;
    const payload = {
      customShape: {
        d: combinedD, fillRule: 'evenodd',
        fillOpacity: onlyOpen ? 0 : (normRef.fillOpacity ?? ref.fillOpacity ?? 1),
        hasBorder: onlyOpen || (normRef.strokeWidth || 0) > 0 || (normRef.fillOpacity ?? 1) === 0,
        strokeDash: Boolean(normRef.strokeDash), defaultStrokeWidth: normRef.strokeWidth || 2.5
      },
      color: ref.fill || activeColor, label
    };
    if (saveToLib) onSaveAndAdd?.(payload); else onAddToCanvas?.(payload);
  };

  const patchSelected = (patchObj) => {
    if (selectedIds.length === 0) return;
    commitObjects(objects.map((o) => (selSet.has(o.id) ? { ...o, ...patchObj } : o)));
  };

  return {
    svgRef, u, objects, history, selectedIds, setSelectedIds, selSet, selectedObjs, selBounds, primaryObj, primaryContours,
    multiSelect, setMultiSelect, tool, setTool, subTool, setSubTool, layersOpen, setLayersOpen,
    sbMode, setSbMode, sbPreviewD, wireframe, setWireframe,
    activeColor, setActiveColor, activeStroke, setActiveStroke,
    shapeSides, setShapeSides, shapeInnerPct, setShapeInnerPct, shapeCornerR, setShapeCornerR, nodeRoundR, setNodeRoundR,
    shapeName, setShapeName, exportMode, setExportMode, svgDraft, setSvgDraft,
    lockRatio, setLockRatio, wDraft, setWDraft, hDraft, setHDraft, rotSliderDeg, setRotSliderDeg,
    symTab, setSymTab, mirrorAxis, setMirrorAxis, repeatCount, setRepeatCount, repeatStartDeg, setRepeatStartDeg, repeatSpreadDeg, setRepeatSpreadDeg, repeatAngles,
    activeNode, activeNodeObj, isPenOpen, penHover, setPenHover, liveXform, setLiveXform, snapGuides,
    commitObjects, handleUndo, handleRedo, handleCanvasDown, handleCanvasMove, handleCanvasUp,
    handleAddShape, handleDeleteSelected, handleDuplicateSelected, handleRunBool, handleCompoundCombine,
    handleAlignCanvas, handleAlignSelection, handleDistributeSelection, nudgeSelected, applyTransformMatrix,
    applyExactDimensions, commitSliderRotation, handleOffsetSelected, handleRoundAllCorners, handleOutlineStroke,
    handleSimplifySelected, handleJoinEnds, handleSplitParts,
    handleMirrorCopyAxis, handleMirrorFlipAcross, handleMirrorWeld, handleApplyRepeat,
    handleSvgFile, handleImportSvgText, handleCopySvg, handleDownloadSvg,
    moveObjectOrder, patchActiveNodeAction, handleUndoPenPoint, handleClosePenContour, handleFinishPenOpen,
    handleFinish, patchSelected
  };
}
