import React, { Suspense, lazy, memo, useEffect, useId, useMemo, useRef, useState } from 'react';
import { RotateCw, Check, X, Eraser, Minus, Plus, RotateCcw, ArrowDownRight, Move } from 'lucide-react';
import { getTextNaturalMaxWidth, TextLayerContent } from '../utils/textRenderer';
import { getPatternCssStyle } from '../utils/patternMaker';
import { hasBgTransparency } from '../color/colorPalette';
import { resolveMoodFilter } from '../utils/moodFilters';
import { renderShapeSVG } from '../shapes/shapeSvgRenderer';
import {
  collectOtherLayerTargets,
  computeMoveGuides,
  computeRotateSnap,
  triggerHapticTick
} from '../utils/smartGuides';
import { CanvasSmartGuides, CanvasSmartHud } from './CanvasSmartGuides';
import WatermarkOverlay from './WatermarkOverlay';

const LazyStudioSvg = lazy(() =>
  import('../shapes/build/ShapeStudioCanvas').then((m) => ({ default: m.ShapeStudioSvgLayer }))
);
const LazyStudioOverlay = lazy(() =>
  import('../shapes/build/ShapeStudioCanvas').then((m) => ({ default: m.ShapeStudioOverlayUI }))
);

export const ObjectLayerContent = memo(function ObjectLayerContent({ layer }) {
  const reactUid = useId().replace(/:/g, '');
  const isMedia = layer.type === 'image' || layer.type === 'sticker';
  const layerMood = isMedia
    ? resolveMoodFilter(layer.moodFilter)
    : { filterParts: [], tintCss: null, blendMode: 'normal' };

  const filters = [...layerMood.filterParts];
  if (layer.shadow) {
    filters.push(`drop-shadow(${layer.shadowX ?? 0}px ${layer.shadowY ?? 4}px ${layer.shadowBlur ?? 8}px ${layer.shadowColor || 'rgba(0,0,0,0.8)'})`);
  }
  if (layer.glowEnabled) {
    const gb = layer.glowBlur ?? 14;
    const gc = layer.glowColor || '#38bdf8';
    filters.push(`drop-shadow(0px 0px ${gb}px ${gc}) drop-shadow(0px 0px ${Math.round(gb * 0.45)}px ${gc})`);
  }
  if (layer.embossEnabled) {
    filters.push(`drop-shadow(-1px -1px 0px rgba(255,255,255,0.55)) drop-shadow(2px 2px 1px rgba(0,0,0,0.75))`);
  }
  if (layer.brightness !== undefined && layer.brightness !== 100) {
    filters.push(`brightness(${layer.brightness}%)`);
  }
  if (layer.contrast !== undefined && layer.contrast !== 100) {
    filters.push(`contrast(${layer.contrast}%)`);
  }
  if (layer.saturate !== undefined && layer.saturate !== 100) {
    filters.push(`saturate(${layer.saturate}%)`);
  }
  if (layer.hueRotate) {
    filters.push(`hue-rotate(${layer.hueRotate}deg)`);
  }
  if (layer.blur) {
    filters.push(`blur(${layer.blur}px)`);
  }

  const has3dObj =
    (layer.rotateX ?? 0) !== 0 ||
    (layer.rotateY ?? 0) !== 0 ||
    (layer.skewX ?? 0) !== 0 ||
    (layer.skewY ?? 0) !== 0 ||
    Boolean(layer.flipH) ||
    Boolean(layer.flipV);
  const transform3d = has3dObj
    ? [
        'perspective(420px)',
        `rotateX(${layer.rotateX ?? 0}deg)`,
        `rotateY(${layer.rotateY ?? 0}deg)`,
        `skew(${layer.skewX ?? 0}deg, ${layer.skewY ?? 0}deg)`,
        `scale(${layer.flipH ? -1 : 1}, ${layer.flipV ? -1 : 1})`
      ].join(' ')
    : undefined;

  const depthShadows = layer.text3dEnabled
    ? Array.from({ length: layer.depth3d ?? 5 }, (_, i) => (
        <div
          key={i}
          style={{
            position: 'absolute',
            inset: 0,
            transform: `translate(${(i + 1) * 1.2}px, ${(i + 1) * 1.2}px)`,
            opacity: 0.45,
            pointerEvents: 'none',
            zIndex: -1
          }}
        >
          {!isMedia && renderShapeSVG(
            layer.shapeId,
            layer.color3d || '#334155',
            layer.opacity ?? 0.85,
            null,
            0,
            layer.customShape,
            `${reactUid}_3d_${i}`,
            false,
            Boolean(layer.shapeFillOff)
          )}
        </div>
      ))
    : null;

  const colEnabled = Boolean(isMedia && layer.colorizeEnabled && layer.colorizeColor);
  const colIntensity = Math.max(0, Math.min(1, (layer.colorizeIntensity ?? 100) / 100));
  const hideBaseImg = colEnabled && colIntensity >= 0.99;
  const hasCustomH = Boolean(layer.height);

  const content = isMedia ? (
    <div
      style={{
        position: 'relative',
        width: '100%',
        height: hasCustomH ? '100%' : 'auto',
        opacity: layer.opacity ?? 1,
        borderRadius: layer.borderRadius ? `${layer.borderRadius}px` : 0,
        overflow: layer.borderRadius ? 'hidden' : 'visible',
        border: layer.strokeEnabled ? `${layer.strokeWidth ?? 2}px solid ${layer.strokeColor || '#ffffff'}` : 'none'
      }}
    >
      <img
        src={layer.src}
        alt=""
        draggable={false}
        style={{
          width: '100%',
          height: hasCustomH ? '100%' : 'auto',
          objectFit: hasCustomH ? 'fill' : undefined,
          opacity: hideBaseImg ? 0 : 1,
          display: 'block',
          pointerEvents: 'none'
        }}
      />
      {layerMood.tintCss && !hideBaseImg && (
        <div
          style={{
            position: 'absolute',
            inset: 0,
            backgroundColor: layerMood.tintCss,
            mixBlendMode: layerMood.blendMode,
            WebkitMaskImage: `url(${layer.src})`,
            maskImage: `url(${layer.src})`,
            WebkitMaskSize: '100% 100%',
            maskSize: '100% 100%',
            WebkitMaskRepeat: 'no-repeat',
            maskRepeat: 'no-repeat',
            pointerEvents: 'none'
          }}
        />
      )}
      {colEnabled && (
        <div
          style={{
            position: 'absolute',
            inset: 0,
            background: layer.colorizeColor,
            opacity: colIntensity,
            WebkitMaskImage: `url(${layer.src})`,
            maskImage: `url(${layer.src})`,
            WebkitMaskSize: '100% 100%',
            maskSize: '100% 100%',
            WebkitMaskRepeat: 'no-repeat',
            maskRepeat: 'no-repeat',
            pointerEvents: 'none'
          }}
        />
      )}
    </div>
  ) : layer.maskImageSrc ? (
    (() => {
      const maskId = `shm_${reactUid}`;
      const mz = layer.maskZoom ?? 1;
      const mx = layer.maskX ?? 0;
      const my = layer.maskY ?? 0;
      const maskSvg = renderShapeSVG(
        layer.shapeId,
        '#ffffff',
        1,
        null,
        0,
        layer.customShape,
        `${reactUid}_m`,
        false,
        Boolean(layer.shapeFillOff)
      );
      return (
        <svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" viewBox="0 0 100 100" preserveAspectRatio="none" style={{ opacity: layer.opacity ?? 0.95, display: 'block', overflow: 'visible' }}>
          <defs>
            <mask id={maskId}>{maskSvg.props.children}</mask>
          </defs>
          <g mask={`url(#${maskId})`}>
            <image
              href={layer.maskImageSrc}
              x={50 + mx - (100 * mz) / 2}
              y={50 + my - (100 * mz) / 2}
              width={100 * mz}
              height={100 * mz}
              preserveAspectRatio="xMidYMid slice"
            />
          </g>
          {layer.strokeEnabled && (
            <g style={{ pointerEvents: 'none' }}>
              {renderShapeSVG(
                layer.shapeId,
                'transparent',
                1,
                layer.strokeColor || '#ffffff',
                layer.strokeWidth ?? 2,
                layer.customShape,
                `${reactUid}_ms`,
                Boolean(layer.strokeDash),
                true
              ).props.children}
            </g>
          )}
        </svg>
      );
    })()
  ) : (
    renderShapeSVG(
      layer.shapeId,
      layer.color,
      layer.opacity ?? 0.85,
      layer.strokeEnabled ? (layer.strokeColor || '#ffffff') : null,
      layer.strokeWidth ?? 2,
      layer.customShape,
      reactUid,
      Boolean(layer.strokeDash),
      Boolean(layer.shapeFillOff)
    )
  );

  return (
    <div style={{ position: 'relative', width: '100%', height: '100%', transform: transform3d, filter: filters.join(' ') || 'none' }}>
      {depthShadows}
      {content}
      {layer.shadow3dEnabled && (
        <div
          style={{
            position: 'absolute',
            left: '15%',
            right: '15%',
            bottom: `-${layer.shadow3dY ?? 16}px`,
            height: 10,
            borderRadius: '50%',
            background: 'rgba(0,0,0,0.8)',
            opacity: (layer.shadow3dOpacity ?? 50) / 100,
            filter: `blur(${layer.shadow3dBlur ?? 7}px)`,
            pointerEvents: 'none'
          }}
        />
      )}
      {layer.reflectionEnabled && (
        <div
          style={{
            position: 'absolute',
            top: `calc(100% + ${layer.reflectionOffset ?? 4}px)`,
            left: 0,
            right: 0,
            height: '100%',
            transform: 'scaleY(-1)',
            opacity: (layer.reflectionOpacity ?? 40) / 100,
            maskImage: 'linear-gradient(to top, rgba(0,0,0,0.85), transparent 80%)',
            WebkitMaskImage: 'linear-gradient(to top, rgba(0,0,0,0.85), transparent 80%)',
            pointerEvents: 'none'
          }}
        >
          {content}
        </div>
      )}
    </div>
  );
});

const BRUSH_COLORS = ['#f8fafc', '#fda4af', '#f43f5e', '#fde047', '#38bdf8', '#86efac', '#0f172a'];
const EMPTY_GUIDES = { vLines: [], hLines: [], spacing: [] };

const zoomToSlider = (z) => Math.log10(Math.max(1, Math.min(100, z))) * 50;
const sliderToZoom = (s) => Math.pow(10, Math.max(0, Math.min(100, s)) / 50);
const formatZoomLabel = (z) => (z < 10 ? `${Number(z.toFixed(1))}x` : `${Math.round(z)}x`);

const CanvasArea = memo(function CanvasArea({
  canvasRef,
  canvasSize,
  bgConfig,
  layers,
  selectedId,
  setSelectedId,
  updateLayer,
  onBatchUpdateLayers,
  groupIds = [],
  onExitGroupMove,
  onDoubleClickText,
  gridOn,
  magnetOn,
  drawMode,
  onFinishDrawing,
  onCancelDrawing,
  watermark,
  zoomMode,
  onExitZoomMode,
  zoom,
  setZoom,
  pan,
  setPan,
  shapeBuilderStudio = null
}) {
  const workspaceRef = useRef(null);
  const dragInfo = useRef(null);
  const didDragRef = useRef(false);
  const dragResetTimerRef = useRef(null);
  const pendingMoveRef = useRef(null);
  const rafIdRef = useRef(null);
  const lastSnapKeyRef = useRef('');
  const [guides, setGuides] = useState(EMPTY_GUIDES);
  const [hud, setHud] = useState(null);
  const [avail, setAvail] = useState({ w: 340, h: 340 });

  const isBuilder = Boolean(shapeBuilderStudio);
  const isGroupMode = !zoomMode && !drawMode && !isBuilder && Array.isArray(groupIds) && groupIds.length >= 2;
  const groupSet = useMemo(() => new Set(groupIds || []), [groupIds]);

  const wsPointers = useRef(new Map());
  const wsGesture = useRef({
    mode: null,
    startX: 0,
    startY: 0,
    origPanX: 0,
    origPanY: 0,
    dist0: 1,
    midX0: 0,
    midY0: 0,
    origZoom: 1
  });

  useEffect(() => {
    if (!zoomMode) {
      wsPointers.current.clear();
      wsGesture.current.mode = null;
    } else {
      dragInfo.current = null;
      isDrawingRef.current = false;
      setGuides(EMPTY_GUIDES);
      setHud(null);
    }
  }, [zoomMode]);

  useEffect(() => {
    const el = workspaceRef.current;
    if (!el) return;
    const measure = () => {
      const r = el.getBoundingClientRect();
      setAvail({ w: Math.max(200, r.width - 12), h: Math.max(200, r.height - 12) });
    };
    measure();
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(measure);
      ro.observe(el);
      return () => ro.disconnect();
    }
  }, []);

  const ratio = (canvasSize?.width || 1080) / (canvasSize?.height || 1080);
  let boxW = avail.w;
  let boxH = Math.round(boxW / ratio);
  if (boxH > avail.h) {
    boxH = avail.h;
    boxW = Math.round(boxH * ratio);
  }
  const drawW = boxW * 2;
  const drawH = boxH * 2;

  const patternStyle = useMemo(
    () => (!bgConfig.transparent ? getPatternCssStyle(bgConfig.pattern) : null),
    [bgConfig.transparent, bgConfig.pattern]
  );
  const bgMood = useMemo(
    () => (!bgConfig.transparent ? resolveMoodFilter(bgConfig.moodFilter) : { filterParts: [], tintCss: null, blendMode: 'normal' }),
    [bgConfig.transparent, bgConfig.moodFilter]
  );
  const bgFilterParts = useMemo(() => {
    const parts = [...bgMood.filterParts];
    if (bgConfig.brightness !== undefined && bgConfig.brightness !== 100) parts.push(`brightness(${bgConfig.brightness}%)`);
    if (bgConfig.contrast !== undefined && bgConfig.contrast !== 100) parts.push(`contrast(${bgConfig.contrast}%)`);
    return parts;
  }, [bgMood, bgConfig.brightness, bgConfig.contrast]);
  const showChecker = useMemo(
    () => bgConfig.transparent || (!bgConfig.useImage && hasBgTransparency(bgConfig.gradient)),
    [bgConfig.transparent, bgConfig.useImage, bgConfig.gradient]
  );

  const clampPan = (nx, ny, z = zoom) => {
    if (z <= 1.01) return { x: 0, y: 0 };
    const maxX = (boxW * z) / 2;
    const maxY = (boxH * z) / 2;
    return {
      x: Math.max(-maxX, Math.min(maxX, nx)),
      y: Math.max(-maxY, Math.min(maxY, ny))
    };
  };

  const applyZoom = (rawZoom) => {
    const z = rawZoom <= 1.02 ? 1 : Number(Math.max(1, Math.min(100, rawZoom)).toFixed(2));
    setZoom(z);
    setPan((prev) => (z === 1 ? { x: 0, y: 0 } : clampPan(prev.x, prev.y, z)));
  };

  const startPinchFromPointers = () => {
    if (!workspaceRef.current || wsPointers.current.size < 2) return;
    const wsRect = workspaceRef.current.getBoundingClientRect();
    const cx = wsRect.left + wsRect.width / 2;
    const cy = wsRect.top + wsRect.height / 2;
    const [p1, p2] = Array.from(wsPointers.current.values());
    const dist0 = Math.hypot(p2.x - p1.x, p2.y - p1.y) || 1;
    wsGesture.current = {
      mode: 'pinch',
      dist0,
      midX0: (p1.x + p2.x) / 2 - cx,
      midY0: (p1.y + p2.y) / 2 - cy,
      origZoom: zoom,
      origPanX: pan.x,
      origPanY: pan.y
    };
  };

  const handleWsPointerDown = (e) => {
    if (!zoomMode) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    wsPointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (wsPointers.current.size === 2) {
      startPinchFromPointers();
    } else if (wsPointers.current.size === 1) {
      wsGesture.current = {
        mode: 'pan',
        startX: e.clientX,
        startY: e.clientY,
        origPanX: pan.x,
        origPanY: pan.y
      };
    }
  };

  const handleWsPointerMove = (e) => {
    if (!zoomMode || !wsPointers.current.has(e.pointerId)) return;
    wsPointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (wsPointers.current.size >= 2 && wsGesture.current.mode === 'pinch') {
      const g = wsGesture.current;
      const wsRect = workspaceRef.current.getBoundingClientRect();
      const cx = wsRect.left + wsRect.width / 2;
      const cy = wsRect.top + wsRect.height / 2;
      const [p1, p2] = Array.from(wsPointers.current.values());
      const dist1 = Math.hypot(p2.x - p1.x, p2.y - p1.y);
      const rawZ = g.origZoom * (dist1 / g.dist0);
      const nextZ = rawZ <= 1.02 ? 1 : Number(Math.max(1, Math.min(100, rawZ)).toFixed(2));
      const midX1 = (p1.x + p2.x) / 2 - cx;
      const midY1 = (p1.y + p2.y) / 2 - cy;
      const rawPanX = midX1 - ((g.midX0 - g.origPanX) / g.origZoom) * nextZ;
      const rawPanY = midY1 - ((g.midY0 - g.origPanY) / g.origZoom) * nextZ;
      setZoom(nextZ);
      setPan(nextZ === 1 ? { x: 0, y: 0 } : clampPan(rawPanX, rawPanY, nextZ));
    } else if (wsPointers.current.size === 1 && wsGesture.current.mode === 'pan') {
      const g = wsGesture.current;
      const dx = e.clientX - g.startX;
      const dy = e.clientY - g.startY;
      setPan(clampPan(g.origPanX + dx, g.origPanY + dy, zoom));
    }
  };

  const handleWsPointerUp = (e) => {
    if (!zoomMode) return;
    wsPointers.current.delete(e.pointerId);
    if (wsPointers.current.size === 1) {
      const [rem] = Array.from(wsPointers.current.values());
      wsGesture.current = {
        mode: 'pan',
        startX: rem.x,
        startY: rem.y,
        origPanX: pan.x,
        origPanY: pan.y
      };
    } else if (wsPointers.current.size === 0) {
      wsGesture.current.mode = null;
    }
  };

  const drawCanvasRef = useRef(null);
  const isDrawingRef = useRef(false);
  const [drawColor, setDrawColor] = useState('#f8fafc');
  const [drawSize, setDrawSize] = useState(6);

  useEffect(() => {
    if (drawMode && drawCanvasRef.current) {
      drawCanvasRef.current.getContext('2d').clearRect(0, 0, drawW, drawH);
    }
  }, [drawMode, drawW, drawH]);

  const getDrawCoords = (e) => {
    const rect = drawCanvasRef.current.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * drawW,
      y: ((e.clientY - rect.top) / rect.height) * drawH
    };
  };

  const handleDrawDown = (e) => {
    if (zoomMode) return;
    e.stopPropagation();
    const ctx = drawCanvasRef.current.getContext('2d');
    const { x, y } = getDrawCoords(e);
    isDrawingRef.current = true;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.strokeStyle = drawColor;
    ctx.lineWidth = drawSize * 2;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.lineTo(x + 0.1, y + 0.1);
    ctx.stroke();
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handleDrawMove = (e) => {
    if (zoomMode || !isDrawingRef.current) return;
    const ctx = drawCanvasRef.current.getContext('2d');
    const { x, y } = getDrawCoords(e);
    ctx.lineTo(x, y);
    ctx.stroke();
  };

  const handleDrawUp = () => { isDrawingRef.current = false; };
  const handleClearDraw = () => { if (drawCanvasRef.current) drawCanvasRef.current.getContext('2d').clearRect(0, 0, drawW, drawH); };

  const handleSaveDraw = () => {
    const c = drawCanvasRef.current;
    if (!c) return onCancelDrawing?.();
    const ctx = c.getContext('2d');
    const { data, width, height } = ctx.getImageData(0, 0, c.width, c.height);

    let minX = width, minY = height, maxX = -1, maxY = -1;
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        if (data[(y * width + x) * 4 + 3] > 0) {
          if (x < minX) minX = x;
          if (y < minY) minY = y;
          if (x > maxX) maxX = x;
          if (y > maxY) maxY = y;
        }
      }
    }
    if (maxX < minX || maxY < minY) return onCancelDrawing?.();

    const pad = 12;
    minX = Math.max(0, minX - pad);
    minY = Math.max(0, minY - pad);
    maxX = Math.min(width - 1, maxX + pad);
    maxY = Math.min(height - 1, maxY + pad);

    const cropW = maxX - minX + 1;
    const cropH = maxY - minY + 1;
    const out = document.createElement('canvas');
    out.width = cropW;
    out.height = cropH;
    out.getContext('2d').drawImage(c, minX, minY, cropW, cropH, 0, 0, cropW, cropH);

    onFinishDrawing?.({
      src: out.toDataURL('image/png'),
      x: ((minX + cropW / 2) / width) * 100,
      y: ((minY + cropH / 2) / height) * 100,
      width: Math.max(40, Math.round(cropW / 2))
    });
  };

  const startGroupDrag = (e) => {
    if (!isGroupMode || !canvasRef.current) return;
    e.stopPropagation();
    clearTimeout(dragResetTimerRef.current);
    didDragRef.current = false;
    const rect = canvasRef.current.getBoundingClientRect();
    const targets = layers.filter((l) => groupSet.has(l.id) && !l.locked);
    if (!targets.length) return;
    const origPositions = targets.map((l) => ({ id: l.id, x: l.x, y: l.y }));
    const xs = origPositions.map((p) => p.x);
    const ys = origPositions.map((p) => p.y);
    dragInfo.current = {
      mode: 'group-move',
      startX: e.clientX,
      startY: e.clientY,
      rect,
      origPositions,
      origCenterX: (Math.min(...xs) + Math.max(...xs)) / 2,
      origCenterY: (Math.min(...ys) + Math.max(...ys)) / 2
    };
    lastSnapKeyRef.current = '';
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerDown = (e, layer, mode = 'move') => {
    if (zoomMode || drawMode || isBuilder) return;
    if (isGroupMode) {
      startGroupDrag(e);
      return;
    }
    if (layer.locked) return;
    e.stopPropagation();
    clearTimeout(dragResetTimerRef.current);
    didDragRef.current = false;
    setSelectedId(layer.id);
    const rect = canvasRef.current.getBoundingClientRect();
    const layerEl = mode === 'move' ? e.currentTarget : e.currentTarget.parentElement;
    const domW = layerEl?.offsetWidth || layer.width || 110;
    const domH = layer.type === 'shape'
      ? (layer.height || layer.width || 110)
      : (layer.height || layerEl?.offsetHeight || 60);

    const isText = layer.type === 'text';
    const isCurvedText = isText && Math.abs(layer.curve ?? 0) > 1;
    const naturalMaxW = isText && !isCurvedText ? getTextNaturalMaxWidth(layer, boxW) : Math.round(boxW * 1.5);
    const startW = isText && !isCurvedText
      ? Math.min(naturalMaxW, layer.width || domW)
      : (layer.width || domW);

    dragInfo.current = {
      id: layer.id,
      type: layer.type,
      isCurvedText,
      naturalMaxW,
      mode,
      startX: e.clientX,
      startY: e.clientY,
      origX: layer.x,
      origY: layer.y,
      origW: startW,
      hasManualWidth: Boolean(layer.width),
      hasManualHeight: Boolean(layer.height),
      origH: domH,
      origFontSize: layer.fontSize || 22,
      origRot: layer.rotation || 0,
      origZoom: zoom,
      rect,
      draggedSizePct: { w: (domW / boxW) * 100, h: (domH / boxH) * 100 },
      otherTargets: mode === 'move'
        ? collectOtherLayerTargets(layers, layer.id, canvasRef.current, boxW, boxH)
        : []
    };
    lastSnapKeyRef.current = '';
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  useEffect(() => () => {
    if (rafIdRef.current !== null) cancelAnimationFrame(rafIdRef.current);
    clearTimeout(dragResetTimerRef.current);
  }, []);

  const processDragMove = (clientX, clientY) => {
    const d = dragInfo.current;
    if (!d || zoomMode) return;
    const dx = clientX - d.startX;
    const dy = clientY - d.startY;
    if (Math.abs(dx) > 2 || Math.abs(dy) > 2) {
      didDragRef.current = true;
    }

    if (d.mode === 'group-move') {
      let dxPct = (dx / d.rect.width) * 100;
      let dyPct = (dy / d.rect.height) * 100;
      const vLines = [];
      const hLines = [];

      if (magnetOn) {
        if (Math.abs(d.origCenterX + dxPct - 50) <= 1.8) {
          dxPct = 50 - d.origCenterX;
          vLines.push({ pos: 50, kind: 'center' });
        }
        if (Math.abs(d.origCenterY + dyPct - 50) <= 1.8) {
          dyPct = 50 - d.origCenterY;
          hLines.push({ pos: 50, kind: 'center' });
        }
      }

      const snapKey = `${vLines.length}:${hLines.length}`;
      if (magnetOn && (vLines.length || hLines.length) && snapKey !== lastSnapKeyRef.current) {
        triggerHapticTick();
      }
      lastSnapKeyRef.current = snapKey;

      const updates = {};
      for (const p of d.origPositions) {
        updates[p.id] = {
          x: Number(Math.max(2, Math.min(98, p.x + dxPct)).toFixed(2)),
          y: Number(Math.max(2, Math.min(98, p.y + dyPct)).toFixed(2))
        };
      }
      setGuides({ vLines, hLines, spacing: [] });
      setHud({
        type: 'move',
        x: Math.round(d.origCenterX + dxPct),
        y: Math.round(d.origCenterY + dyPct),
        snapped: vLines.length > 0 || hLines.length > 0,
        matched: vLines.length > 0 || hLines.length > 0
      });
      onBatchUpdateLayers?.(updates);
      return;
    }

    if (d.mode === 'move') {
      const rawX = Math.max(2, Math.min(98, d.origX + (dx / d.rect.width) * 100));
      const rawY = Math.max(2, Math.min(98, d.origY + (dy / d.rect.height) * 100));
      const res = computeMoveGuides({
        rawX,
        rawY,
        draggedSizePct: d.draggedSizePct,
        otherTargets: d.otherTargets,
        magnetOn
      });

      if (magnetOn && res.snapKey && res.snapKey !== lastSnapKeyRef.current) {
        triggerHapticTick();
      }
      lastSnapKeyRef.current = res.snapKey;

      setGuides({ vLines: res.vLines, hLines: res.hLines, spacing: res.spacing });
      setHud({
        type: 'move',
        x: Math.round(res.x),
        y: Math.round(res.y),
        snapped: res.snapped,
        matched: res.vLines.length > 0 || res.hLines.length > 0 || res.spacing.length > 0
      });
      updateLayer(d.id, { x: res.x, y: res.y });
    } else if (d.mode === 'scale') {
      const rad = ((d.origRot || 0) * Math.PI) / 180;
      const z = d.origZoom || 1;
      const localDx = (dx * Math.cos(rad) + dy * Math.sin(rad)) / z;
      const localDy = (-dx * Math.sin(rad) + dy * Math.cos(rad)) / z;
      const rawFactor =
        1 +
        (localDx / Math.max(16, d.origW / 2) + localDy / Math.max(16, d.origH / 2)) / 2;
      const maxDim = Math.round(Math.max(boxW, boxH) * 1.6);

      if (d.type === 'text') {
        const minF = d.hasManualWidth
          ? Math.max(10 / d.origFontSize, 28 / d.origW)
          : 10 / d.origFontSize;
        const maxF = d.hasManualWidth
          ? Math.min(120 / d.origFontSize, maxDim / d.origW)
          : 120 / d.origFontSize;
        const f = Math.max(minF, Math.min(maxF, rawFactor));
        const nextSize = Math.round(d.origFontSize * f);
        if (d.hasManualWidth) {
          const nextW = Math.round(d.origW * f);
          updateLayer(d.id, { fontSize: nextSize, width: nextW });
          setHud({ type: 'scale', text: `Font: ${nextSize}px • W: ${nextW}px` });
        } else {
          updateLayer(d.id, { fontSize: nextSize });
          setHud({ type: 'scale', text: `Font: ${nextSize}px` });
        }
      } else if (d.type === 'shape') {
        const minF = Math.max(20 / d.origW, 20 / d.origH);
        const maxF = Math.min(maxDim / d.origW, maxDim / d.origH);
        const f = Math.max(minF, Math.min(maxF, rawFactor));
        const nextW = Math.round(d.origW * f);
        const nextH = Math.round(d.origH * f);
        updateLayer(d.id, { width: nextW, height: nextH });
        setHud({ type: 'scale', text: `${nextW} x ${nextH}` });
      } else {
        const minF = 24 / d.origW;
        const maxF = maxDim / Math.max(d.origW, d.origH);
        const f = Math.max(minF, Math.min(maxF, rawFactor));
        const nextW = Math.round(d.origW * f);
        if (d.hasManualHeight) {
          const nextH = Math.max(20, Math.round(d.origH * f));
          updateLayer(d.id, { width: nextW, height: nextH });
          setHud({ type: 'scale', text: `${nextW} x ${nextH}` });
        } else {
          updateLayer(d.id, { width: nextW });
          setHud({ type: 'scale', text: `W: ${nextW}px` });
        }
      }
    } else if (d.mode === 'width-r' || d.mode === 'width-l') {
      const rad = ((d.origRot || 0) * Math.PI) / 180;
      const proj = dx * Math.cos(rad) + dy * Math.sin(rad);
      const delta = (d.mode === 'width-r' ? proj * 2 : -proj * 2) / (d.origZoom || 1);

      if (d.type === 'text' && !d.isCurvedText) {
        const maxAllowed = Math.min(Math.round(boxW * 1.5), d.naturalMaxW);
        const rawW = Math.max(28, Math.round(d.origW + delta));
        if (rawW >= maxAllowed - 1) {
          updateLayer(d.id, { width: null });
          setHud({ type: 'size', text: 'Auto-fit' });
        } else {
          updateLayer(d.id, { width: rawW });
          setHud({ type: 'size', text: `Wrap: ${rawW}px` });
        }
      } else {
        const nextW = Math.max(20, Math.min(Math.round(boxW * 1.5), Math.round(d.origW + delta)));
        updateLayer(d.id, { width: nextW });
        setHud({ type: 'size', text: `W: ${nextW}px` });
      }
    } else if (d.mode === 'height-t' || d.mode === 'height-b') {
      const rad = ((d.origRot || 0) * Math.PI) / 180;
      const projY = -dx * Math.sin(rad) + dy * Math.cos(rad);
      const deltaH = (d.mode === 'height-b' ? projY * 2 : -projY * 2) / (d.origZoom || 1);
      const nextH = Math.max(20, Math.min(Math.round(boxH * 1.5), Math.round(d.origH + deltaH)));
      updateLayer(d.id, { height: nextH });
      setHud({ type: 'size', text: `H: ${nextH}px` });
    } else if (d.mode === 'rotate') {
      const layer = layers.find((l) => l.id === d.id);
      if (!layer) return;
      const cx = d.rect.left + (layer.x / 100) * d.rect.width;
      const cy = d.rect.top + (layer.y / 100) * d.rect.height;
      let rawAngle = Math.atan2(clientY - cy, clientX - cx) * (180 / Math.PI) - 90;
      rawAngle = ((rawAngle + 180) % 360 + 360) % 360 - 180;

      const rotRes = computeRotateSnap(rawAngle, magnetOn);
      const rotKey = rotRes.nearKey !== null ? `rot:${rotRes.nearKey}` : '';
      if (magnetOn && rotKey && rotKey !== lastSnapKeyRef.current) {
        triggerHapticTick();
      }
      lastSnapKeyRef.current = rotKey;

      updateLayer(d.id, { rotation: rotRes.angle });
      setHud({ type: 'rotate', angle: rotRes.angle, nearKey: rotRes.nearKey });
    }
  };

  const handlePointerMove = (e) => {
    if (!dragInfo.current || zoomMode) return;
    pendingMoveRef.current = { clientX: e.clientX, clientY: e.clientY };
    if (rafIdRef.current !== null) return;
    rafIdRef.current = requestAnimationFrame(() => {
      rafIdRef.current = null;
      const pt = pendingMoveRef.current;
      pendingMoveRef.current = null;
      if (pt && dragInfo.current) processDragMove(pt.clientX, pt.clientY);
    });
  };

  const handlePointerUp = () => {
    if (rafIdRef.current !== null) {
      cancelAnimationFrame(rafIdRef.current);
      rafIdRef.current = null;
    }
    if (pendingMoveRef.current && dragInfo.current) {
      processDragMove(pendingMoveRef.current.clientX, pendingMoveRef.current.clientY);
    }
    pendingMoveRef.current = null;
    dragInfo.current = null;
    lastSnapKeyRef.current = '';
    setGuides(EMPTY_GUIDES);
    setHud(null);
    if (didDragRef.current) {
      dragResetTimerRef.current = setTimeout(() => {
        didDragRef.current = false;
      }, 60);
    }
  };

  const hasZoom = zoom > 1 || pan.x !== 0 || pan.y !== 0;

  return (
    <main
      ref={workspaceRef}
      className="canvas-workspace"
      style={{ cursor: zoomMode ? 'grab' : undefined }}
      onPointerDown={handleWsPointerDown}
      onPointerMove={handleWsPointerMove}
      onPointerUp={handleWsPointerUp}
      onPointerCancel={handleWsPointerUp}
      onWheel={(e) => {
        if (!zoomMode) return;
        const factor = e.deltaY < 0 ? 1.18 : 1 / 1.18;
        applyZoom(zoom * factor);
      }}
      onClick={() => {
        if (didDragRef.current) {
          didDragRef.current = false;
          return;
        }
        if (!zoomMode && !drawMode && !isGroupMode && !isBuilder) setSelectedId(null);
      }}
    >
      {!isBuilder && <CanvasSmartHud hud={hud} magnetOn={magnetOn} />}

      {isBuilder && !zoomMode && (
        <Suspense fallback={null}>
          <LazyStudioOverlay studio={shapeBuilderStudio} />
        </Suspense>
      )}

      {isGroupMode && (
        <div
          className="canvas-zoom-hud"
          onClick={(e) => e.stopPropagation()}
          onPointerDown={(e) => e.stopPropagation()}
        >
          <div className="canvas-zoom-bar" style={{ width: 'auto', padding: '5px 10px', gap: 10 }}>
            <Move size={13} color="#38bdf8" />
            <span style={{ fontSize: 11, fontWeight: 700, color: '#e2e8f0' }}>
              Group ({groupIds.length}) - Drag to Move
            </span>
            <button
              type="button"
              className="canvas-zoom-btn"
              style={{ background: '#0284c7', borderColor: '#38bdf8', width: 'auto', borderRadius: 999, padding: '0 9px', gap: 4, fontSize: 11, fontWeight: 700 }}
              onClick={onExitGroupMove}
            >
              <Check size={12} /> Done
            </button>
          </div>
        </div>
      )}

      {zoomMode && (
        <div
          className="canvas-zoom-hud"
          onClick={(e) => e.stopPropagation()}
          onPointerDown={(e) => e.stopPropagation()}
        >
          <div className="canvas-zoom-bar">
            <button
              className="canvas-zoom-btn"
              onClick={() => applyZoom(sliderToZoom(zoomToSlider(zoom) - 8))}
              title="Zoom Out"
            >
              <Minus size={13} />
            </button>
            <input
              type="range"
              min="0"
              max="100"
              step="0.5"
              value={zoomToSlider(zoom)}
              onChange={(e) => applyZoom(sliderToZoom(Number(e.target.value)))}
            />
            <button
              className="canvas-zoom-btn"
              onClick={() => applyZoom(sliderToZoom(zoomToSlider(zoom) + 8))}
              title="Zoom In"
            >
              <Plus size={13} />
            </button>
            <span className="canvas-zoom-label">{formatZoomLabel(zoom)}</span>
            <button
              className="canvas-zoom-btn"
              style={{ background: '#0284c7', borderColor: '#38bdf8' }}
              onClick={onExitZoomMode}
              title="Done"
            >
              <Check size={13} />
            </button>
            <button
              className="canvas-zoom-btn"
              style={{ opacity: hasZoom ? 1 : 0.4 }}
              disabled={!hasZoom}
              onClick={() => {
                setZoom(1);
                setPan({ x: 0, y: 0 });
              }}
              title="Reset"
            >
              <RotateCcw size={12} />
            </button>
          </div>
        </div>
      )}

      <div
        ref={canvasRef}
        className={`canvas-box ${showChecker ? 'canvas-transparent-bg' : ''}`}
        style={{
          width: `${boxW}px`,
          height: `${boxH}px`,
          transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
          transition: wsGesture.current.mode ? 'none' : 'transform 0.08s ease-out',
          pointerEvents: zoomMode ? 'none' : undefined
        }}
        onPointerDown={(e) => {
          if (isGroupMode) startGroupDrag(e);
        }}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
      >
        {!bgConfig.transparent && (
          <div
            style={{
              position: 'absolute',
              inset: 0,
              background: bgConfig.gradient,
              filter: bgFilterParts.length ? bgFilterParts.join(' ') : 'none',
              pointerEvents: 'none'
            }}
          >
            {bgConfig.useImage && (
              <img
                src={bgConfig.imageSrc}
                alt="Background"
                className="canvas-bg-img"
                style={{
                  opacity: bgConfig.imageOpacity ?? 0.65,
                  filter: `blur(${bgConfig.blur ?? 0}px)`
                }}
              />
            )}
            {patternStyle && <div className="canvas-overlay" style={patternStyle} />}
          </div>
        )}

        {bgMood.tintCss && (
          <div
            className="canvas-overlay"
            style={{ backgroundColor: bgMood.tintCss, mixBlendMode: bgMood.blendMode }}
          />
        )}

        {!bgConfig.transparent && bgConfig.overlayGradient !== 'none' && (
          <div
            className="canvas-overlay"
            style={{ background: bgConfig.overlayGradient || 'radial-gradient(circle, transparent 40%, rgba(0,0,0,0.65) 100%)' }}
          />
        )}

        {gridOn && <div className="grid-lines" />}
        <CanvasSmartGuides guides={guides} />

        {layers.map((layer, index) => {
          if (layer.visible === false) return null;
          const isGrouped = isGroupMode && groupSet.has(layer.id);
          const isSelected = !drawMode && !isGroupMode && !isBuilder && layer.id === selectedId;
          const isCurvedText = layer.type === 'text' && Math.abs(layer.curve ?? 0) > 1;
          const layerHeightStyle =
            layer.type === 'shape'
              ? `${layer.height || layer.width}px`
              : layer.type !== 'text' && layer.height
              ? `${layer.height}px`
              : 'auto';

          return (
            <div
              key={layer.id}
              data-layer-id={layer.id}
              className={`layer-item ${isSelected ? 'layer-selected' : ''}`}
              onClick={(e) => {
                if (!zoomMode && !isBuilder) e.stopPropagation();
              }}
              onPointerDown={(e) => handlePointerDown(e, layer, 'move')}
              onDoubleClick={(e) => {
                if (zoomMode || isGroupMode || isBuilder) return;
                e.stopPropagation();
                if (!layer.locked && layer.type === 'text') onDoubleClickText(layer);
              }}
              style={{
                left: `${layer.x}%`,
                top: `${layer.y}%`,
                width: layer.type === 'text'
                  ? (isCurvedText && layer.width ? `${layer.width}px` : 'max-content')
                  : `${layer.width}px`,
                height: layerHeightStyle,
                transform: `translate(-50%, -50%) rotate(${layer.rotation || 0}deg)`,
                outline: isGrouped ? '1.5px dashed #38bdf8' : undefined,
                mixBlendMode: layer.blendMode || 'normal',
                pointerEvents: isBuilder ? 'none' : undefined,
                zIndex: index + 1
              }}
            >
              {layer.type === 'text' ? (
                <TextLayerContent layer={layer} canvasBoxW={boxW} />
              ) : (
                <ObjectLayerContent layer={layer} />
              )}

              {isSelected && (
                <>
                  <div
                    className="handle-width-l"
                    onPointerDown={(e) => handlePointerDown(e, layer, 'width-l')}
                    onDoubleClick={(e) => {
                      e.stopPropagation();
                      if (layer.type === 'text') updateLayer(layer.id, { width: null });
                    }}
                  />
                  <div
                    className="handle-width-r"
                    onPointerDown={(e) => handlePointerDown(e, layer, 'width-r')}
                    onDoubleClick={(e) => {
                      e.stopPropagation();
                      if (layer.type === 'text') updateLayer(layer.id, { width: null });
                    }}
                  />
                  {layer.type !== 'text' && (
                    <>
                      <div
                        className="handle-height-t"
                        onPointerDown={(e) => handlePointerDown(e, layer, 'height-t')}
                      />
                      <div
                        className="handle-height-b"
                        onPointerDown={(e) => handlePointerDown(e, layer, 'height-b')}
                      />
                    </>
                  )}
                  <div
                    className="handle-scale-br"
                    title="Resize"
                    onPointerDown={(e) => handlePointerDown(e, layer, 'scale')}
                  >
                    <ArrowDownRight size={11} />
                  </div>
                  <div className="handle-rotate" onPointerDown={(e) => handlePointerDown(e, layer, 'rotate')}>
                    <RotateCw size={10} />
                  </div>
                </>
              )}
            </div>
          );
        })}

        <WatermarkOverlay wm={watermark} boxW={boxW} />

        {isBuilder && (
          <Suspense fallback={null}>
            <LazyStudioSvg studio={shapeBuilderStudio} />
          </Suspense>
        )}

        {drawMode && (
          <canvas
            ref={drawCanvasRef}
            width={drawW}
            height={drawH}
            className="draw-canvas-overlay"
            onPointerDown={handleDrawDown}
            onPointerMove={handleDrawMove}
            onPointerUp={handleDrawUp}
            onPointerCancel={handleDrawUp}
          />
        )}
      </div>

      {drawMode && !zoomMode && (
        <div
          className="draw-toolbar"
          onClick={(e) => e.stopPropagation()}
          onPointerDown={(e) => e.stopPropagation()}
        >
          <div className="draw-colors">
            {BRUSH_COLORS.map((c) => (
              <button
                key={c}
                onClick={() => setDrawColor(c)}
                style={{
                  width: 20,
                  height: 20,
                  borderRadius: '50%',
                  background: c,
                  border: drawColor === c ? '2px solid #38bdf8' : '1px solid rgba(255,255,255,0.25)',
                  cursor: 'pointer'
                }}
              />
            ))}
          </div>
          <div className="draw-actions">
            <input type="range" min="2" max="20" value={drawSize} onChange={(e) => setDrawSize(Number(e.target.value))} style={{ flex: 1, minWidth: 0, accentColor: '#38bdf8' }} />
            <button className="draw-btn" onClick={handleClearDraw} title="Clear"><Eraser size={14} /></button>
            <button className="draw-btn cancel" onClick={onCancelDrawing} title="Cancel"><X size={14} /></button>
            <button className="draw-btn done" onClick={handleSaveDraw} title="Save"><Check size={14} /> Save</button>
          </div>
        </div>
      )}
    </main>
  );
});

export default CanvasArea;
