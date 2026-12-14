import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  X, Check, Magnet, Grid3X3, Undo2, Redo2, MousePointer, PenTool,
  Hexagon, Move, Trash2, Copy, CheckSquare, FlipHorizontal, FlipVertical,
  Maximize2, Eye, Plus, Minus, Navigation
} from 'lucide-react';
import { parseGradientCss, splitSvgStopColor } from '../color/colorPalette';
import ColorPickerStrip from '../color/ColorPickerStrip';
import { showToast } from '../utils/mediaCache';
import {
  createPrimitiveObject,
  evalCubicMidpoint,
  getGroupBounds,
  getObjectBounds,
  getObjectPathD,
  isZeroHandle,
  makeNode,
  splitBezierSegment,
  transformObject
} from './shapeVectorEngine';
import {
  applyShapeBuilder,
  createShapeArrangement,
  findFaceAtPoint,
  hitTestObjects,
  previewSelectedFaces,
  renderObjectsToPng,
  runQuickBoolean
} from './shapeBoolEngine';
import './ShapeStudio.css';

const SHAPE_CATALOG = [
  { id: 'circle', label: 'Circle' },
  { id: 'rect', label: 'Box' },
  { id: 'triangle', label: 'Triangle' },
  { id: 'polygon', label: 'Polygon' },
  { id: 'star', label: 'Star' }
];

const uid = () => `obj_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
const f = (n) => Number(n.toFixed(2));

function makeObjFromPrim(kind, cx, cy, fill, stroke, sides = 5) {
  const prim = createPrimitiveObject(kind, { cx, cy, r: 22, sides });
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

function ShapeBuilderIcon({ size = 18 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
      <circle cx="9.5" cy="9.5" r="5.5" />
      <circle cx="14.5" cy="14.5" r="5.5" strokeDasharray="2.5 2" />
      <path d="M12 12l4 8 1.5-3 3-1.5-8.5-3.5z" fill="currentColor" stroke="none" />
    </svg>
  );
}

function renderGradientDef(id, colorStr) {
  const parsed =
    typeof colorStr === 'string' && (colorStr.includes('linear-gradient') || colorStr.includes('radial-gradient'))
      ? parseGradientCss(colorStr)
      : null;
  if (!parsed) return null;
  if (parsed.type === 'radial') {
    return (
      <radialGradient key={id} id={id} gradientUnits="userSpaceOnUse" cx={parsed.cx ?? 50} cy={parsed.cy ?? 50} r={65}>
        {parsed.stops.map((st, idx) => {
          const s = splitSvgStopColor(st.color);
          return <stop key={idx} offset={`${clamp(st.pos, 0, 100)}%`} stopColor={s.color} stopOpacity={s.opacity} />;
        })}
      </radialGradient>
    );
  }
  const rad = (((parsed.angle ?? 135) - 90) * Math.PI) / 180;
  const dx = Math.cos(rad) * 50;
  const dy = Math.sin(rad) * 50;
  return (
    <linearGradient
      key={id}
      id={id}
      gradientUnits="userSpaceOnUse"
      x1={f(50 - dx)}
      y1={f(50 - dy)}
      x2={f(50 + dx)}
      y2={f(50 + dy)}
    >
      {parsed.stops.map((st, idx) => {
        const s = splitSvgStopColor(st.color);
        return <stop key={idx} offset={`${clamp(st.pos, 0, 100)}%`} stopColor={s.color} stopOpacity={s.opacity} />;
      })}
    </linearGradient>
  );
}

export default function ShapeStudioModal({
  onClose,
  onAddToCanvas,
  onSaveAndAdd
}) {
  const studioUid = useId().replace(/:/g, '');
  const svgRef = useRef(null);

  const [objects, setObjects] = useState(() => [
    makeObjFromPrim('circle', 41, 50, '#38bdf8', '#e0f2fe'),
    makeObjFromPrim('circle', 59, 50, '#fda4af', '#ffe4e6')
  ]);
  const [history, setHistory] = useState({ past: [], future: [] });
  const [selectedIds, setSelectedIds] = useState([]);
  const [multiSelect, setMultiSelect] = useState(false);

  const [tool, setTool] = useState('select');
  const [popover, setPopover] = useState(null);
  const [colorPopOpen, setColorPopOpen] = useState(false);
  const [doneMenuOpen, setDoneMenuOpen] = useState(false);

  const [sbMode, setSbMode] = useState('merge');
  const [sbPreviewD, setSbPreviewD] = useState('');
  const [wireframe, setWireframe] = useState(false);
  const [snapOn, setSnapOn] = useState(true);
  const [gridOn, setGridOn] = useState(true);

  const [activeColor, setActiveColor] = useState('#38bdf8');
  const [activeStroke, setActiveStroke] = useState('#ffffff');
  const [shapeSides, setShapeSides] = useState(5);
  const [shapeName, setShapeName] = useState('');

  const [viewBox, setViewBox] = useState({ x: -10, y: -10, size: 120 });
  const zoom = 120 / viewBox.size;

  const [activeNodeIdx, setActiveNodeIdx] = useState(null);
  const [liveXform, setLiveXform] = useState(null);
  const [snapGuides, setSnapGuides] = useState({ v: [], h: [] });

  const pointersRef = useRef(new Map());
  const pinchRef = useRef(null);
  const actionRef = useRef(null);
  const arrangementRef = useRef(null);
  const sbTouchedRef = useRef(new Set());

  const arrangement = useMemo(() => {
    if (tool !== 'shapebuilder') return null;
    return createShapeArrangement(objects);
  }, [tool, objects]);

  useEffect(() => {
    arrangementRef.current = arrangement;
    setSbPreviewD('');
    sbTouchedRef.current.clear();
  }, [arrangement]);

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
      setActiveNodeIdx(null);
      return { past: h.past.slice(0, -1), future: [objects, ...h.future.slice(0, 30)] };
    });
  };

  const handleRedo = () => {
    setHistory((h) => {
      if (h.future.length === 0) return h;
      const next = h.future[0];
      setObjects(next);
      setSelectedIds([]);
      setActiveNodeIdx(null);
      return { past: [...h.past, objects], future: h.future.slice(1) };
    });
  };

  const clampVB = (vb) => {
    const size = clamp(vb.size, 15, 220);
    return { x: clamp(vb.x, -80, 180 - size), y: clamp(vb.y, -80, 180 - size), size };
  };

  const zoomBy = (factor) => {
    setViewBox((vb) => {
      const cx = vb.x + vb.size / 2;
      const cy = vb.y + vb.size / 2;
      const newSize = clamp(vb.size / factor, 15, 220);
      return clampVB({ x: cx - newSize / 2, y: cy - newSize / 2, size: newSize });
    });
  };

  const resetView = () => setViewBox({ x: -10, y: -10, size: 120 });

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
      x: viewBox.x + ((clientX - rect.left - (rect.width - minD) / 2) / minD) * viewBox.size,
      y: viewBox.y + ((clientY - rect.top - (rect.height - minD) / 2) / minD) * viewBox.size
    };
  };

  const snapPoint = (x, y) => {
    if (!snapOn) return { x, y };
    let sx = x, sy = y;
    if (Math.abs(sx - 50) < 2 / zoom) sx = 50;
    else if (gridOn && Math.abs(sx - Math.round(sx / 5) * 5) < 1.3 / zoom) sx = Math.round(sx / 5) * 5;
    if (Math.abs(sy - 50) < 2 / zoom) sy = 50;
    else if (gridOn && Math.abs(sy - Math.round(sy / 5) * 5) < 1.3 / zoom) sy = Math.round(sy / 5) * 5;
    return { x: sx, y: sy };
  };

  const selSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const selectedObjs = useMemo(() => objects.filter((o) => selSet.has(o.id)), [objects, selSet]);
  const selBounds = useMemo(() => (selectedObjs.length ? getGroupBounds(selectedObjs) : null), [selectedObjs]);
  const primaryObj = selectedObjs[selectedObjs.length - 1] || null;

  const computeObjectSnap = (rawDx, rawDy, b0, otherBounds) => {
    if (!snapOn) return { dx: rawDx, dy: rawDy, v: [], h: [] };
    const thresh = 1.8 / zoom;

    const xRefs = [{ pos: 50, kind: 'center' }];
    const yRefs = [{ pos: 50, kind: 'center' }];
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

  const handleCanvasDown = (e) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    setPopover(null);
    setColorPopOpen(false);
    setDoneMenuOpen(false);

    if (pointersRef.current.size === 2) {
      actionRef.current = null;
      setLiveXform(null);
      setSnapGuides({ v: [], h: [] });
      const pts = Array.from(pointersRef.current.values());
      const dist0 = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y) || 1;
      const mid0 = { x: (pts[0].x + pts[1].x) / 2, y: (pts[0].y + pts[1].y) / 2 };
      pinchRef.current = { vb0: { ...viewBox }, dist0, mid0, svgMid0: clientToSvg(mid0.x, mid0.y) };
      return;
    }
    if (pointersRef.current.size > 2) return;

    const raw = clientToSvg(e.clientX, e.clientY);

    if (tool === 'pan') {
      actionRef.current = { type: 'pan', startClient: { x: e.clientX, y: e.clientY }, vb0: { ...viewBox } };
      return;
    }

    if (tool === 'shapebuilder') {
      const arr = arrangementRef.current;
      sbTouchedRef.current = new Set();
      if (arr) {
        const hit = findFaceAtPoint(arr, raw);
        if (hit) {
          sbTouchedRef.current.add(hit.index);
          setSbPreviewD(previewSelectedFaces(arr, sbTouchedRef.current));
        }
      }
      actionRef.current = { type: 'sb' };
      return;
    }

    if (tool === 'node') {
      const hitR = Math.max(2.2, 7.5 / zoom);
      if (primaryObj && primaryObj.kind === 'bezier' && primaryObj.nodes) {
        if (activeNodeIdx !== null && primaryObj.nodes[activeNodeIdx]) {
          const nd = primaryObj.nodes[activeNodeIdx];
          if (!isZeroHandle(nd.inX, nd.inY) && Math.hypot(nd.x + nd.inX - raw.x, nd.y + nd.inY - raw.y) < hitR) {
            actionRef.current = { type: 'drag-handle', objId: primaryObj.id, idx: activeNodeIdx, which: 'in', snapObjs: objects, moved: false };
            return;
          }
          if (!isZeroHandle(nd.outX, nd.outY) && Math.hypot(nd.x + nd.outX - raw.x, nd.y + nd.outY - raw.y) < hitR) {
            actionRef.current = { type: 'drag-handle', objId: primaryObj.id, idx: activeNodeIdx, which: 'out', snapObjs: objects, moved: false };
            return;
          }
        }
        for (let i = 0; i < primaryObj.nodes.length; i++) {
          if (Math.hypot(primaryObj.nodes[i].x - raw.x, primaryObj.nodes[i].y - raw.y) < hitR) {
            setActiveNodeIdx(i);
            actionRef.current = { type: 'drag-node', objId: primaryObj.id, idx: i, snapObjs: objects, moved: false };
            return;
          }
        }
        const segCount = primaryObj.closed ? primaryObj.nodes.length : primaryObj.nodes.length - 1;
        for (let i = 0; i < segCount; i++) {
          const p1 = primaryObj.nodes[i];
          const p2 = primaryObj.nodes[(i + 1) % primaryObj.nodes.length];
          const mid = evalCubicMidpoint(p1, p2);
          if (Math.hypot(mid.x - raw.x, mid.y - raw.y) < hitR * 0.9) {
            const sp = splitBezierSegment(p1, p2);
            const nextNodes = [...primaryObj.nodes];
            nextNodes[i] = sp.left;
            const nxt = (i + 1) % primaryObj.nodes.length;
            let newIdx = i + 1;
            if (i === primaryObj.nodes.length - 1 && primaryObj.closed) {
              nextNodes[0] = sp.right;
              nextNodes.push(sp.mid);
              newIdx = nextNodes.length - 1;
            } else {
              nextNodes[nxt] = sp.right;
              nextNodes.splice(i + 1, 0, sp.mid);
            }
            const nextObjs = objects.map((o) => (o.id === primaryObj.id ? { ...o, nodes: nextNodes } : o));
            commitObjects(nextObjs);
            setActiveNodeIdx(newIdx);
            actionRef.current = { type: 'drag-node', objId: primaryObj.id, idx: newIdx, snapObjs: nextObjs, moved: false };
            return;
          }
        }
      }
      const hitObj = hitTestObjects(objects, raw);
      if (hitObj) {
        setSelectedIds([hitObj.id]);
        setActiveNodeIdx(null);
      } else {
        setActiveNodeIdx(null);
      }
      return;
    }

    if (tool === 'pen') {
      const sp = snapPoint(raw.x, raw.y);
      const hitR = Math.max(2.5, 7 / zoom);
      const isOpen = primaryObj && primaryObj.kind === 'bezier' && !primaryObj.closed && primaryObj.nodes?.length >= 1;
      if (isOpen && primaryObj.nodes.length >= 3 && Math.hypot(primaryObj.nodes[0].x - raw.x, primaryObj.nodes[0].y - raw.y) < hitR) {
        commitObjects(objects.map((o) => (o.id === primaryObj.id ? { ...o, closed: true, fillOpacity: 0.85 } : o)));
        return;
      }
      const nd = makeNode(sp.x, sp.y, 0, 0, 0, 0, 'corner');
      if (isOpen) {
        setObjects(objects.map((o) => (o.id === primaryObj.id ? { ...o, nodes: [...o.nodes, nd] } : o)));
        actionRef.current = { type: 'pen-curve', objId: primaryObj.id, idx: primaryObj.nodes.length, anchor: sp, snapObjs: objects };
      } else {
        const newObj = {
          id: uid(),
          name: 'Pen Path',
          kind: 'bezier',
          closed: false,
          nodes: [nd],
          fillRule: 'evenodd',
          fill: activeColor,
          fillOpacity: 0,
          stroke: activeStroke,
          strokeWidth: 1.5,
          strokeDash: false,
          visible: true,
          locked: false
        };
        setObjects([...objects, newObj]);
        setSelectedIds([newObj.id]);
        actionRef.current = { type: 'pen-curve', objId: newObj.id, idx: 0, anchor: sp, snapObjs: objects };
      }
      return;
    }

    if (tool === 'select') {
      const hitR = Math.max(2.6, 7 / zoom);
      if (selBounds) {
        const rotY = selBounds.minY - 8 / zoom;
        if (Math.hypot(selBounds.cx - raw.x, rotY - raw.y) < hitR) {
          actionRef.current = { type: 'rotate', cx: selBounds.cx, cy: selBounds.cy, startAng: Math.atan2(raw.y - selBounds.cy, raw.x - selBounds.cx) };
          return;
        }
        if (Math.hypot(selBounds.maxX - raw.x, selBounds.maxY - raw.y) < hitR) {
          actionRef.current = { type: 'scale', cx: selBounds.cx, cy: selBounds.cy, baseDist: Math.max(2, Math.hypot(selBounds.maxX - selBounds.cx, selBounds.maxY - selBounds.cy)) };
          return;
        }
        if (Math.hypot(selBounds.maxX - raw.x, selBounds.cy - raw.y) < hitR) {
          actionRef.current = { type: 'scale-x', cx: selBounds.cx, cy: selBounds.cy, baseHalfW: Math.max(1.5, selBounds.width / 2) };
          return;
        }
        if (Math.hypot(selBounds.cx - raw.x, selBounds.maxY - raw.y) < hitR) {
          actionRef.current = { type: 'scale-y', cx: selBounds.cx, cy: selBounds.cy, baseHalfH: Math.max(1.5, selBounds.height / 2) };
          return;
        }
      }

      const hit = hitTestObjects(objects, raw);
      if (hit) {
        let nextSel = selectedIds;
        if (multiSelect || e.shiftKey) {
          nextSel = selSet.has(hit.id) ? selectedIds : [...selectedIds, hit.id];
          setSelectedIds(nextSel);
        } else if (!selSet.has(hit.id)) {
          nextSel = [hit.id];
          setSelectedIds(nextSel);
        }
        const nextSet = new Set(nextSel);
        const b0 = getGroupBounds(objects.filter((o) => nextSet.has(o.id)));
        const otherBounds = objects.filter((o) => !nextSet.has(o.id) && o.visible !== false).map(getObjectBounds);
        actionRef.current = { type: 'move', startSvg: raw, b0, otherBounds };
      } else {
        if (!multiSelect) setSelectedIds([]);
      }
    }
  };

  const handleCanvasMove = (e) => {
    if (pointersRef.current.has(e.pointerId)) {
      pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    }
    if (pointersRef.current.size === 2 && pinchRef.current && svgRef.current) {
      const pts = Array.from(pointersRef.current.values());
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y) || 1;
      const mid = { x: (pts[0].x + pts[1].x) / 2, y: (pts[0].y + pts[1].y) / 2 };
      const { vb0, dist0, mid0, svgMid0 } = pinchRef.current;
      const rect = svgRef.current.getBoundingClientRect();
      const minD = Math.min(rect.width, rect.height) || 1;
      const newSize = clamp(vb0.size / (dist / dist0), 15, 220);
      const sc = vb0.size / newSize;
      setViewBox(
        clampVB({
          x: svgMid0.x - (svgMid0.x - vb0.x) / sc - ((mid.x - mid0.x) / minD) * newSize,
          y: svgMid0.y - (svgMid0.y - vb0.y) / sc - ((mid.y - mid0.y) / minD) * newSize,
          size: newSize
        })
      );
      return;
    }

    const act = actionRef.current;
    if (!act) return;

    if (act.type === 'pan' && svgRef.current) {
      const rect = svgRef.current.getBoundingClientRect();
      const minD = Math.min(rect.width, rect.height) || 1;
      setViewBox(
        clampVB({
          x: act.vb0.x - ((e.clientX - act.startClient.x) / minD) * act.vb0.size,
          y: act.vb0.y - ((e.clientY - act.startClient.y) / minD) * act.vb0.size,
          size: act.vb0.size
        })
      );
      return;
    }

    const raw = clientToSvg(e.clientX, e.clientY);

    if (act.type === 'sb') {
      const arr = arrangementRef.current;
      if (!arr) return;
      const hit = findFaceAtPoint(arr, raw);
      if (hit && !sbTouchedRef.current.has(hit.index)) {
        sbTouchedRef.current.add(hit.index);
        setSbPreviewD(previewSelectedFaces(arr, sbTouchedRef.current));
      }
      return;
    }

    if (act.type === 'move') {
      const sn = computeObjectSnap(raw.x - act.startSvg.x, raw.y - act.startSvg.y, act.b0, act.otherBounds);
      setSnapGuides({ v: sn.v, h: sn.h });
      setLiveXform({ dx: sn.dx, dy: sn.dy, sx: 1, sy: 1, rot: 0, cx: act.b0.cx, cy: act.b0.cy });
      return;
    }

    if (act.type === 'scale') {
      const d = Math.max(2, Math.hypot(raw.x - act.cx, raw.y - act.cy));
      const s = clamp(d / act.baseDist, 0.12, 6);
      setLiveXform({ dx: 0, dy: 0, sx: s, sy: s, rot: 0, cx: act.cx, cy: act.cy });
      return;
    }

    if (act.type === 'scale-x') {
      const sx = clamp(Math.abs(raw.x - act.cx) / act.baseHalfW, 0.12, 6);
      setLiveXform({ dx: 0, dy: 0, sx, sy: 1, rot: 0, cx: act.cx, cy: act.cy });
      return;
    }

    if (act.type === 'scale-y') {
      const sy = clamp(Math.abs(raw.y - act.cy) / act.baseHalfH, 0.12, 6);
      setLiveXform({ dx: 0, dy: 0, sx: 1, sy, rot: 0, cx: act.cx, cy: act.cy });
      return;
    }

    if (act.type === 'rotate') {
      let deg = ((Math.atan2(raw.y - act.cy, raw.x - act.cx) - act.startAng) * 180) / Math.PI;
      if (snapOn) {
        const snapAng = Math.round(deg / 15) * 15;
        if (Math.abs(deg - snapAng) < 4) deg = snapAng;
      }
      setLiveXform({ dx: 0, dy: 0, sx: 1, sy: 1, rot: deg, cx: act.cx, cy: act.cy });
      return;
    }

    if (act.type === 'pen-curve') {
      const dx = raw.x - act.anchor.x;
      const dy = raw.y - act.anchor.y;
      if (Math.hypot(dx, dy) > 1.4 / zoom) {
        setObjects((prev) =>
          prev.map((o) =>
            o.id !== act.objId
              ? o
              : { ...o, nodes: o.nodes.map((nd, i) => (i === act.idx ? { ...nd, inX: -dx, inY: -dy, outX: dx, outY: dy, mode: 'smooth' } : nd)) }
          )
        );
      }
      return;
    }

    if (act.type === 'drag-node') {
      act.moved = true;
      const sp = snapPoint(raw.x, raw.y);
      setObjects((prev) =>
        prev.map((o) =>
          o.id !== act.objId
            ? o
            : { ...o, nodes: o.nodes.map((nd, i) => (i === act.idx ? { ...nd, x: sp.x, y: sp.y } : nd)) }
        )
      );
      return;
    }

    if (act.type === 'drag-handle') {
      act.moved = true;
      setObjects((prev) =>
        prev.map((o) =>
          o.id !== act.objId
            ? o
            : {
                ...o,
                nodes: o.nodes.map((nd, i) => {
                  if (i !== act.idx) return nd;
                  const hx = raw.x - nd.x, hy = raw.y - nd.y;
                  if (act.which === 'out') {
                    if (nd.mode === 'smooth') {
                      const len = Math.hypot(nd.inX, nd.inY) || Math.hypot(hx, hy) || 1;
                      const cl = Math.hypot(hx, hy) || 1;
                      return { ...nd, outX: hx, outY: hy, inX: -(hx / cl) * len, inY: -(hy / cl) * len };
                    }
                    return { ...nd, outX: hx, outY: hy };
                  }
                  if (nd.mode === 'smooth') {
                    const len = Math.hypot(nd.outX, nd.outY) || Math.hypot(hx, hy) || 1;
                    const cl = Math.hypot(hx, hy) || 1;
                    return { ...nd, inX: hx, inY: hy, outX: -(hx / cl) * len, outY: -(hy / cl) * len };
                  }
                  return { ...nd, inX: hx, inY: hy };
                })
              }
        )
      );
    }
  };

  const handleCanvasUp = (e) => {
    pointersRef.current.delete(e.pointerId);
    if (pointersRef.current.size < 2) pinchRef.current = null;
    const act = actionRef.current;
    actionRef.current = null;
    setSnapGuides({ v: [], h: [] });

    if (liveXform) {
      const { dx, dy, sx, sy, rot, cx, cy } = liveXform;
      setLiveXform(null);
      if (Math.abs(dx) > 0.1 || Math.abs(dy) > 0.1 || Math.abs(sx - 1) > 0.01 || Math.abs(sy - 1) > 0.01 || Math.abs(rot) > 0.2) {
        const rad = (rot * Math.PI) / 180;
        const cos = Math.cos(rad), sin = Math.sin(rad);
        const xformFn = (x, y) => {
          const rx = (x - cx) * sx;
          const ry = (y - cy) * sy;
          return { x: cx + dx + rx * cos - ry * sin, y: cy + dy + rx * sin + ry * cos };
        };
        commitObjects(objects.map((o) => (selSet.has(o.id) ? transformObject(o, xformFn) : o)));
      }
    }

    if (!act) return;

    if (act.type === 'sb') {
      if (sbTouchedRef.current.size > 0 && arrangementRef.current) {
        const next = applyShapeBuilder({
          allObjects: objects,
          arrangement: arrangementRef.current,
          selectedIndices: sbTouchedRef.current,
          mode: sbMode
        });
        commitObjects(next);
      }
      setSbPreviewD('');
      sbTouchedRef.current.clear();
      return;
    }

    if (act.type === 'pen-curve' || ((act.type === 'drag-node' || act.type === 'drag-handle') && act.moved)) {
      if (act.snapObjs) {
        setHistory((h) => ({ past: [...h.past.slice(-30), act.snapObjs], future: [] }));
      }
    }
  };

  const handleAddShape = (kind) => {
    const jitter = (objects.length % 4) * 3 - 4.5;
    const obj = makeObjFromPrim(kind, 50 + jitter, 50 + jitter, activeColor, activeStroke, shapeSides);
    commitObjects([...objects, obj]);
    setSelectedIds([obj.id]);
    setPopover(null);
  };

  const handleDeleteSelected = () => {
    if (selectedIds.length === 0) return;
    commitObjects(objects.filter((o) => !selSet.has(o.id)));
    setSelectedIds([]);
    setActiveNodeIdx(null);
  };

  const handleDuplicateSelected = () => {
    if (selectedIds.length === 0) return;
    const copies = selectedObjs.map((o) => ({
      ...transformObject(o, (x, y) => ({ x: x + 6, y: y + 6 })),
      id: uid(),
      name: `${o.name || 'Shape'} Copy`
    }));
    commitObjects([...objects, ...copies]);
    setSelectedIds(copies.map((c) => c.id));
  };

  const handleRunBool = (op) => {
    if (selectedIds.length < 2) return;
    const next = runQuickBoolean(objects, selectedIds, op);
    commitObjects(next);
    setSelectedIds([]);
  };

  const handleFinish = (saveToLib = false) => {
    const vis = objects.filter((o) => o.visible !== false);
    if (vis.length === 0) {
      showToast('Add a shape first', 'info');
      return;
    }

    let combinedD = '';
    if (vis.length === 1) {
      combinedD = getObjectPathD(vis[0]);
    } else {
      const merged = runQuickBoolean(vis, vis.map((o) => o.id), 'union');
      combinedD = merged.length === 1 ? getObjectPathD(merged[0]) : vis.map(getObjectPathD).filter(Boolean).join(' ');
    }

    if (!combinedD) {
      showToast('Unable to build shape', 'error');
      return;
    }

    const ref = primaryObj || vis[vis.length - 1];
    const customShape = {
      d: combinedD,
      fillRule: 'evenodd',
      fillOpacity: ref.fillOpacity ?? 1,
      hasBorder: (ref.strokeWidth || 0) > 0 || (ref.fillOpacity ?? 1) === 0,
      strokeDash: Boolean(ref.strokeDash),
      defaultStrokeWidth: ref.strokeWidth || 2.5
    };
    const label = shapeName.trim() || ref.name || 'Vector Shape';
    const payload = { customShape, color: ref.fill || activeColor, label };

    setDoneMenuOpen(false);
    if (saveToLib) onSaveAndAdd?.(payload);
    else onAddToCanvas?.(payload);
  };

  const handleFinishMultiColor = () => {
    const vis = objects.filter((o) => o.visible !== false);
    if (vis.length === 0) {
      showToast('Add a shape first', 'info');
      return;
    }
    const res = renderObjectsToPng(vis, 960);
    if (!res) {
      showToast('Unable to render graphic', 'error');
      return;
    }
    setDoneMenuOpen(false);
    onAddToCanvas?.({
      asGraphicImage: true,
      src: res.src,
      width: res.width,
      label: shapeName.trim() || 'Multi-Color Shape'
    });
  };

  const handleDoneClick = () => {
    const vis = objects.filter((o) => o.visible !== false);
    if (vis.length === 0) {
      showToast('Add a shape first', 'info');
      return;
    }
    const styleSet = new Set(vis.map((o) => `${o.fill}|${o.fillOpacity}|${o.strokeWidth}|${o.stroke}`));
    if (vis.length >= 2 && styleSet.size >= 2) {
      setColorPopOpen(false);
      setDoneMenuOpen((v) => !v);
    } else {
      handleFinish(false);
    }
  };

  const patchSelected = (patchObj) => {
    if (selectedIds.length === 0) return;
    commitObjects(objects.map((o) => (selSet.has(o.id) ? { ...o, ...patchObj } : o)));
  };

  const u = viewBox.size / 120;
  const xformAttr = liveXform
    ? `translate(${liveXform.dx}, ${liveXform.dy}) translate(${liveXform.cx}, ${liveXform.cy}) rotate(${liveXform.rot}) scale(${liveXform.sx}, ${liveXform.sy}) translate(${-liveXform.cx}, ${-liveXform.cy})`
    : undefined;

  const curFill = primaryObj ? primaryObj.fill : activeColor;
  const isGrad = typeof curFill === 'string' && curFill.includes('gradient');

  let hudText = `${zoom.toFixed(1)}x`;
  if (tool === 'shapebuilder') hudText = `Shape Builder (${sbMode === 'merge' ? '+ Merge' : '- Erase'})`;
  else if (liveXform && liveXform.rot !== 0) hudText = `${Math.round(liveXform.rot)}°`;
  else if (liveXform && (liveXform.sx !== 1 || liveXform.sy !== 1) && selBounds) {
    hudText = `${Math.round(selBounds.width * liveXform.sx)} × ${Math.round(selBounds.height * liveXform.sy)}`;
  }

  return (
    <div className="vs-root">
      <header className="vs-topbar">
        <div className="vs-top-group">
          <button type="button" className="vs-icon-btn" onClick={onClose} title="Close"><X size={18} /></button>
          <button type="button" className={`vs-icon-btn ${snapOn ? 'magnet-on' : ''}`} onClick={() => setSnapOn(!snapOn)} title="Snap"><Magnet size={16} /></button>
          <button type="button" className={`vs-icon-btn ${wireframe ? 'active' : ''}`} onClick={() => setWireframe(!wireframe)} title="Wireframe"><Eye size={16} /></button>
          <button type="button" className={`vs-icon-btn ${gridOn ? 'active' : ''}`} onClick={() => setGridOn(!gridOn)} title="Grid"><Grid3X3 size={15} /></button>
        </div>

        <div className="vs-top-group">
          <button type="button" className="vs-icon-btn" disabled={history.past.length === 0} onClick={handleUndo} title="Undo"><Undo2 size={16} /></button>
          <button type="button" className="vs-icon-btn" disabled={history.future.length === 0} onClick={handleRedo} title="Redo"><Redo2 size={16} /></button>
        </div>

        <div className="vs-top-group">
          <div className="vs-swatch-pair" onClick={() => { setDoneMenuOpen(false); setColorPopOpen(!colorPopOpen); }} title="Color & Stroke">
            <span className="vs-color-dot" style={{ background: curFill }} />
            <span className="vs-stroke-dot" style={{ borderColor: primaryObj ? primaryObj.stroke : activeStroke }} />
          </div>
          <button type="button" className="vs-done-btn save" onClick={() => handleFinish(true)}>Save</button>
          <button type="button" className="vs-done-btn" onClick={handleDoneClick}><Check size={14} /> Done</button>
        </div>
      </header>

      <div className="vs-main">
        <aside className="vs-rail">
          <button type="button" className={`vs-tool-btn ${tool === 'select' ? 'select-active' : ''}`} onClick={() => { setTool('select'); setPopover(null); }} title="Select">
            <MousePointer size={17} />
          </button>
          <button type="button" className={`vs-tool-btn ${tool === 'node' ? 'active' : ''}`} onClick={() => { setTool('node'); setPopover(null); }} title="Node Edit">
            <Navigation size={16} />
          </button>
          <button type="button" className={`vs-tool-btn ${tool === 'pen' ? 'active' : ''}`} onClick={() => { setTool('pen'); setPopover(null); }} title="Pen Tool">
            <PenTool size={17} />
          </button>
          <button type="button" className={`vs-tool-btn ${popover === 'shapes' ? 'active' : ''}`} onClick={() => { setTool('select'); setPopover(popover === 'shapes' ? null : 'shapes'); }} title="Shapes">
            <Hexagon size={17} />
          </button>
          <div className="vs-tool-sep" />
          <button type="button" className={`vs-tool-btn ${tool === 'shapebuilder' ? 'active' : ''}`} onClick={() => { setTool('shapebuilder'); setPopover(popover === 'sb' && tool === 'shapebuilder' ? null : 'sb'); }} title="Shape Builder (+/-)">
            <ShapeBuilderIcon size={18} />
          </button>
          <button type="button" className={`vs-tool-btn ${tool === 'pan' ? 'active' : ''}`} onClick={() => { setTool('pan'); setPopover(null); }} title="Pan">
            <Move size={16} />
          </button>
        </aside>

        <div className="vs-stage">
          <div className="vs-hud-pill">{hudText}</div>

          <svg
            ref={svgRef}
            viewBox={`${viewBox.x} ${viewBox.y} ${viewBox.size} ${viewBox.size}`}
            preserveAspectRatio="xMidYMid meet"
            onPointerDown={handleCanvasDown}
            onPointerMove={handleCanvasMove}
            onPointerUp={handleCanvasUp}
            onPointerCancel={handleCanvasUp}
            style={{ width: '100%', height: '100%', display: 'block', touchAction: 'none' }}
          >
            <defs>
              <pattern id={`${studioUid}_grid`} width="10" height="10" patternUnits="userSpaceOnUse">
                <path d="M 10 0 L 0 0 0 10" fill="none" stroke="rgba(255,255,255,0.06)" strokeWidth={0.4 * u} />
              </pattern>
              {objects.map((o) => renderGradientDef(`${studioUid}_fg_${o.id}`, o.fill))}
            </defs>

            <rect x="0" y="0" width="100" height="100" fill="#14161a" />
            {gridOn && <rect x="0" y="0" width="100" height="100" fill={`url(#${studioUid}_grid)`} />}
            <rect x="0" y="0" width="100" height="100" fill="none" stroke="rgba(255,255,255,0.16)" strokeWidth={0.5 * u} />

            {objects.map((obj) => {
              if (obj.visible === false) return null;
              const d = getObjectPathD(obj);
              if (!d) return null;
              const isSel = selSet.has(obj.id);
              const isWire = wireframe || tool === 'shapebuilder';
              const hasGrad = typeof obj.fill === 'string' && obj.fill.includes('gradient');
              const fillVal = isWire ? 'none' : (obj.fillOpacity ?? 1) <= 0 ? 'none' : hasGrad ? `url(#${studioUid}_fg_${obj.id})` : obj.fill;
              const strokeVal = isWire ? (isSel ? '#38bdf8' : '#cbd5e1') : ((obj.strokeWidth || 0) > 0 || (obj.kind === 'bezier' && obj.closed === false)) ? (obj.stroke || '#ffffff') : 'none';
              const strokeW = isWire ? 0.55 * u : (obj.strokeWidth || 0) > 0 ? obj.strokeWidth : obj.kind === 'bezier' && obj.closed === false ? 1.8 : 0;

              return (
                <g key={obj.id} transform={isSel && xformAttr ? xformAttr : undefined}>
                  <path
                    d={d}
                    fill={fillVal}
                    fillOpacity={isWire ? 0 : (obj.fillOpacity ?? 1)}
                    fillRule={obj.fillRule || 'evenodd'}
                    stroke={strokeVal}
                    strokeWidth={strokeW}
                    strokeDasharray={obj.strokeDash && !isWire ? '4 3' : undefined}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </g>
              );
            })}

            {tool === 'shapebuilder' && arrangement?.faces?.length > 0 && (
              <g style={{ pointerEvents: 'none' }}>
                {arrangement.faces.map((fc) => (
                  <path
                    key={`face_${fc.index}`}
                    d={fc.d}
                    fill="rgba(255, 255, 255, 0.03)"
                    fillRule="evenodd"
                    stroke="rgba(125, 211, 252, 0.52)"
                    strokeWidth={0.45 * u}
                    strokeDasharray={`${1.4 * u} ${1.1 * u}`}
                  />
                ))}
              </g>
            )}

            {sbPreviewD && (
              <path
                d={sbPreviewD}
                fill={sbMode === 'merge' ? 'rgba(56, 189, 248, 0.48)' : 'rgba(244, 63, 94, 0.45)'}
                fillRule="evenodd"
                stroke={sbMode === 'merge' ? '#38bdf8' : '#f43f5e'}
                strokeWidth={0.95 * u}
              />
            )}

            {snapGuides.v.map((g, i) => (
              <line key={`gv_${i}`} x1={g.pos} y1="-50" x2={g.pos} y2="150" stroke={g.kind === 'center' ? '#f43f5e' : '#38bdf8'} strokeWidth={0.5 * u} strokeDasharray={`${2 * u} ${1.5 * u}`} />
            ))}
            {snapGuides.h.map((g, i) => (
              <line key={`gh_${i}`} x1="-50" y1={g.pos} x2="150" y2={g.pos} stroke={g.kind === 'center' ? '#f43f5e' : '#38bdf8'} strokeWidth={0.5 * u} strokeDasharray={`${2 * u} ${1.5 * u}`} />
            ))}

            {tool === 'select' && selBounds && !liveXform && (
              <g style={{ pointerEvents: 'none' }}>
                <rect x={selBounds.minX} y={selBounds.minY} width={selBounds.width} height={selBounds.height} fill="none" stroke="#38bdf8" strokeWidth={0.6 * u} strokeDasharray={`${2 * u} ${1.5 * u}`} />
                <line x1={selBounds.cx} y1={selBounds.minY} x2={selBounds.cx} y2={selBounds.minY - 8 / zoom} stroke="#38bdf8" strokeWidth={0.6 * u} />
                <circle cx={selBounds.cx} cy={selBounds.minY - 8 / zoom} r={2.2 * u} fill="#fbbf24" stroke="#0f172a" strokeWidth={0.5 * u} />
                <circle cx={selBounds.maxX} cy={selBounds.cy} r={2.1 * u} fill="#ffffff" stroke="#0284c7" strokeWidth={0.65 * u} />
                <circle cx={selBounds.cx} cy={selBounds.maxY} r={2.1 * u} fill="#ffffff" stroke="#0284c7" strokeWidth={0.65 * u} />
                <circle cx={selBounds.maxX} cy={selBounds.maxY} r={2.4 * u} fill="#38bdf8" stroke="#ffffff" strokeWidth={0.6 * u} />
              </g>
            )}

            {(tool === 'node' || tool === 'pen') && primaryObj?.kind === 'bezier' && (
              <g style={{ pointerEvents: 'none' }}>
                {tool === 'node' && primaryObj.nodes?.map((p1, i) => {
                  if (!primaryObj.closed && i === primaryObj.nodes.length - 1) return null;
                  const p2 = primaryObj.nodes[(i + 1) % primaryObj.nodes.length];
                  const mid = evalCubicMidpoint(p1, p2);
                  return (
                    <g key={`mid_${i}`}>
                      <circle cx={mid.x} cy={mid.y} r={1.8 * u} fill="#0f172a" stroke="#38bdf8" strokeWidth={0.5 * u} />
                      <line x1={mid.x - 0.8 * u} y1={mid.y} x2={mid.x + 0.8 * u} y2={mid.y} stroke="#38bdf8" strokeWidth={0.5 * u} />
                      <line x1={mid.x} y1={mid.y - 0.8 * u} x2={mid.x} y2={mid.y + 0.8 * u} stroke="#38bdf8" strokeWidth={0.5 * u} />
                    </g>
                  );
                })}
                {primaryObj.nodes?.map((nd, idx) => {
                  const isAct = idx === activeNodeIdx;
                  return (
                    <g key={`nd_${idx}`}>
                      {isAct && !isZeroHandle(nd.inX, nd.inY) && (
                        <>
                          <line x1={nd.x} y1={nd.y} x2={nd.x + nd.inX} y2={nd.y + nd.inY} stroke="#fbbf24" strokeWidth={0.6 * u} />
                          <circle cx={nd.x + nd.inX} cy={nd.y + nd.inY} r={1.8 * u} fill="#fbbf24" />
                        </>
                      )}
                      {isAct && !isZeroHandle(nd.outX, nd.outY) && (
                        <>
                          <line x1={nd.x} y1={nd.y} x2={nd.x + nd.outX} y2={nd.y + nd.outY} stroke="#fbbf24" strokeWidth={0.6 * u} />
                          <circle cx={nd.x + nd.outX} cy={nd.y + nd.outY} r={1.8 * u} fill="#fbbf24" />
                        </>
                      )}
                      <circle cx={nd.x} cy={nd.y} r={(isAct ? 2.8 : 2.1) * u} fill={isAct ? '#38bdf8' : idx === 0 && !primaryObj.closed ? '#4ade80' : '#ffffff'} stroke="#0f172a" strokeWidth={0.6 * u} />
                    </g>
                  );
                })}
              </g>
            )}
          </svg>

          {popover === 'sb' && (
            <div className="vs-popover" style={{ top: 162 }}>
              <button type="button" className={`vs-sb-mode-btn ${sbMode === 'merge' ? 'active' : ''}`} onClick={() => setSbMode('merge')}>
                <Plus size={16} /> <span>Merge</span>
              </button>
              <button type="button" className={`vs-sb-mode-btn erase ${sbMode === 'erase' ? 'active' : ''}`} onClick={() => setSbMode('erase')}>
                <Minus size={16} /> <span>Erase</span>
              </button>
            </div>
          )}

          {popover === 'shapes' && (
            <div className="vs-popover" style={{ top: 118 }}>
              <div className="vs-shape-grid">
                {SHAPE_CATALOG.map((sh) => (
                  <button key={sh.id} type="button" className="vs-shape-cell" onClick={() => handleAddShape(sh.id)}>
                    {sh.label}
                  </button>
                ))}
              </div>
              <div className="slider-row" style={{ marginTop: 2 }}>
                <span style={{ fontSize: 10 }}>Sides: {shapeSides}</span>
                <input type="range" min="3" max="12" value={shapeSides} onChange={(e) => setShapeSides(Number(e.target.value))} />
              </div>
            </div>
          )}

          {doneMenuOpen && (
            <div className="vs-color-pop" style={{ width: 215 }} onPointerDown={(e) => e.stopPropagation()}>
              <div style={{ fontSize: 11, fontWeight: 800, color: '#f8fafc' }}>Export to Canvas</div>
              <button type="button" className="vs-mini-btn active" style={{ padding: '7px 10px' }} onClick={() => handleFinish(false)}>
                Vector Shape (1 Color)
              </button>
              <button type="button" className="vs-mini-btn" style={{ padding: '7px 10px', borderColor: '#38bdf8', color: '#7dd3fc' }} onClick={handleFinishMultiColor}>
                Multi-Color Graphic
              </button>
            </div>
          )}

          {colorPopOpen && (
            <div className="vs-color-pop" onPointerDown={(e) => e.stopPropagation()}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontSize: 11, fontWeight: 800 }}>Fill & Stroke</span>
                <button type="button" className="vs-icon-btn" style={{ width: 22, height: 22 }} onClick={() => setColorPopOpen(false)}><X size={13} /></button>
              </div>
              <div style={{ display: 'flex', gap: 4 }}>
                {[{ id: 'solid', l: 'Solid', op: 1 }, { id: 'glass', l: 'Glass', op: 0.25 }, { id: 'none', l: 'None', op: 0 }].map((m) => (
                  <button key={m.id} type="button" className={`vs-mini-btn ${Math.abs((primaryObj?.fillOpacity ?? 0.88) - m.op) < 0.15 ? 'active' : ''}`} style={{ flex: 1 }} onClick={() => patchSelected({ fillOpacity: m.op })}>{m.l}</button>
                ))}
              </div>
              <ColorPickerStrip
                allowGradient={true}
                colorMode={isGrad ? 'gradient' : 'solid'}
                solidValue={!isGrad ? curFill : '#38bdf8'}
                gradientCss={isGrad ? curFill : ''}
                onSelectSolid={(hex) => { setActiveColor(hex); patchSelected({ fill: hex }); }}
                onSelectGradient={(g) => { setActiveColor(g.css); patchSelected({ fill: g.css }); }}
              />
              <div className="slider-row" style={{ marginTop: 0 }}>
                <span style={{ minWidth: 64 }}>Stroke: {primaryObj?.strokeWidth ?? 0.7}</span>
                <input type="range" min="0" max="8" step="0.5" value={primaryObj?.strokeWidth ?? 0.7} onChange={(e) => patchSelected({ strokeWidth: Number(e.target.value) })} />
              </div>
              <ColorPickerStrip
                allowGradient={false}
                solidValue={primaryObj?.stroke || activeStroke}
                onSelectSolid={(hex) => { setActiveStroke(hex); patchSelected({ stroke: hex }); }}
              />
              <input
                type="text"
                className="modal-textarea"
                style={{ margin: 0, padding: '6px 8px', fontSize: 11 }}
                value={shapeName}
                onChange={(e) => setShapeName(e.target.value)}
                placeholder="Shape name (optional)..."
              />
              <button type="button" className="vs-mini-btn" style={{ borderColor: '#38bdf8', color: '#7dd3fc' }} onClick={handleFinishMultiColor}>
                Add Multi-Color Graphic
              </button>
            </div>
          )}

          {tool === 'node' && activeNodeIdx !== null && primaryObj?.kind === 'bezier' && (
            <div className="vs-bottom-bar" style={{ bottom: 50 }}>
              <button type="button" className="vs-mini-btn" onClick={() => commitObjects(objects.map((o) => o.id !== primaryObj.id ? o : { ...o, nodes: o.nodes.map((n, i) => i === activeNodeIdx ? { ...n, mode: 'smooth' } : n) }))}>Smooth</button>
              <button type="button" className="vs-mini-btn" onClick={() => commitObjects(objects.map((o) => o.id !== primaryObj.id ? o : { ...o, nodes: o.nodes.map((n, i) => i === activeNodeIdx ? { ...n, inX: 0, inY: 0, outX: 0, outY: 0, mode: 'corner' } : n) }))}>Sharp</button>
              <button type="button" className="vs-mini-btn" style={{ color: '#fda4af' }} onClick={() => { commitObjects(objects.map((o) => o.id !== primaryObj.id ? o : { ...o, nodes: o.nodes.filter((_, i) => i !== activeNodeIdx) })); setActiveNodeIdx(null); }}>Del Node</button>
            </div>
          )}

          <div className="vs-bottom-bar">
            <button type="button" className="vs-icon-btn" style={{ color: '#fda4af' }} disabled={selectedIds.length === 0} onClick={handleDeleteSelected} title="Delete"><Trash2 size={15} /></button>
            <button type="button" className="vs-icon-btn" disabled={selectedIds.length === 0} onClick={handleDuplicateSelected} title="Duplicate"><Copy size={15} /></button>
            <button type="button" className={`vs-icon-btn ${multiSelect ? 'active' : ''}`} onClick={() => setMultiSelect(!multiSelect)} title="Multi Select"><CheckSquare size={15} /></button>
            <button type="button" className="vs-icon-btn" disabled={!selBounds} onClick={() => selBounds && commitObjects(objects.map((o) => selSet.has(o.id) ? transformObject(o, (x, y) => ({ x: 2 * selBounds.cx - x, y })) : o))} title="Flip H"><FlipHorizontal size={15} /></button>
            <button type="button" className="vs-icon-btn" disabled={!selBounds} onClick={() => selBounds && commitObjects(objects.map((o) => selSet.has(o.id) ? transformObject(o, (x, y) => ({ x, y: 2 * selBounds.cy - y })) : o))} title="Flip V"><FlipVertical size={15} /></button>
            {selectedIds.length >= 2 && (
              <>
                <button type="button" className="vs-mini-btn active" onClick={() => handleRunBool('union')}>Union</button>
                <button type="button" className="vs-mini-btn" onClick={() => handleRunBool('subtract')}>Cut</button>
              </>
            )}
            <button type="button" className="vs-icon-btn" onClick={() => zoomBy(0.75)} title="Zoom Out"><Minus size={14} /></button>
            <button type="button" className="vs-icon-btn" onClick={() => zoomBy(1.35)} title="Zoom In"><Plus size={14} /></button>
            <button type="button" className="vs-icon-btn" onClick={resetView} title="Fit View"><Maximize2 size={14} /></button>
          </div>
        </div>
      </div>
    </div>
  );
}
