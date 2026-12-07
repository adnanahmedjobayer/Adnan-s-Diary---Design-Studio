import React, { useEffect, useRef, useState } from 'react';
import {
  Eraser, RotateCcw, Undo2, Redo2, X, Check,
  ZoomIn, ZoomOut, Move, Crosshair, Paintbrush
} from 'lucide-react';

export default function ImageEraserModal({
  imageSrc,
  rawSrc,
  onCancel,
  onApply
}) {
  const stageRef = useRef(null);
  const workCanvasRef = useRef(null);
  const origCanvasRef = useRef(null);
  const tempCanvasRef = useRef(null);

  const historyRef = useRef([]);
  const futureRef = useRef([]);
  const strokeRef = useRef(null);
  const panRef = useRef(null);

  const [dims, setDims] = useState({ w: 300, h: 300 });
  const [stageSize, setStageSize] = useState({ w: 320, h: 360 });
  const [tool, setTool] = useState('erase');
  const [brushSize, setBrushSize] = useState(26);
  const [softness, setSoftness] = useState(35);
  const [offsetOn, setOffsetOn] = useState(true);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [cursorHud, setCursorHud] = useState(null);
  const [histTick, setHistTick] = useState(0);

  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const measure = () => {
      const r = el.getBoundingClientRect();
      setStageSize({ w: Math.max(200, r.width - 20), h: Math.max(200, r.height - 20) });
    };
    measure();
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(measure);
      ro.observe(el);
      return () => ro.disconnect();
    }
  }, []);

  useEffect(() => {
    let active = true;
    const load = async () => {
      const curImg = new Image();
      if (imageSrc && !imageSrc.startsWith('data:') && !imageSrc.startsWith('blob:')) {
        curImg.crossOrigin = 'anonymous';
      }
      curImg.src = imageSrc;
      await curImg.decode().catch(() => {});

      const origImg = new Image();
      const origUrl = rawSrc || imageSrc;
      if (origUrl && !origUrl.startsWith('data:') && !origUrl.startsWith('blob:')) {
        origImg.crossOrigin = 'anonymous';
      }
      origImg.src = origUrl;
      await origImg.decode().catch(() => {});

      if (!active) return;
      const nw = curImg.naturalWidth || origImg.naturalWidth || 300;
      const nh = curImg.naturalHeight || origImg.naturalHeight || 300;
      const scale = Math.min(1, 960 / Math.max(nw, nh));
      const w = Math.max(1, Math.round(nw * scale));
      const h = Math.max(1, Math.round(nh * scale));

      setDims({ w, h });

      const wc = workCanvasRef.current;
      if (!wc) return;
      wc.width = w;
      wc.height = h;
      const wCtx = wc.getContext('2d', { willReadFrequently: true });
      wCtx.clearRect(0, 0, w, h);
      wCtx.drawImage(curImg, 0, 0, w, h);

      const oc = document.createElement('canvas');
      oc.width = w;
      oc.height = h;
      oc.getContext('2d').drawImage(origImg, 0, 0, w, h);
      origCanvasRef.current = oc;

      const tc = document.createElement('canvas');
      tc.width = w;
      tc.height = h;
      tempCanvasRef.current = tc;

      historyRef.current = [wCtx.getImageData(0, 0, w, h)];
      futureRef.current = [];
      setHistTick((t) => t + 1);
    };
    load();
    return () => { active = false; };
  }, [imageSrc, rawSrc]);

  const fitScale = Math.min(stageSize.w / dims.w, stageSize.h / dims.h);
  const dispW = Math.max(80, Math.round(dims.w * fitScale));
  const dispH = Math.max(80, Math.round(dims.h * fitScale));

  const pushHistorySnapshot = () => {
    const wc = workCanvasRef.current;
    if (!wc) return;
    const snap = wc.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, wc.width, wc.height);
    historyRef.current = [...historyRef.current.slice(-16), snap];
    futureRef.current = [];
    setHistTick((t) => t + 1);
  };

  const handleUndo = () => {
    if (historyRef.current.length <= 1 || !workCanvasRef.current) return;
    const cur = historyRef.current[historyRef.current.length - 1];
    const prev = historyRef.current[historyRef.current.length - 2];
    historyRef.current = historyRef.current.slice(0, -1);
    futureRef.current = [cur, ...futureRef.current.slice(0, 16)];
    workCanvasRef.current.getContext('2d').putImageData(prev, 0, 0);
    setHistTick((t) => t + 1);
  };

  const handleRedo = () => {
    if (!futureRef.current.length || !workCanvasRef.current) return;
    const next = futureRef.current[0];
    futureRef.current = futureRef.current.slice(1);
    historyRef.current = [...historyRef.current, next];
    workCanvasRef.current.getContext('2d').putImageData(next, 0, 0);
    setHistTick((t) => t + 1);
  };

  const handleReset = () => {
    const wc = workCanvasRef.current;
    const oc = origCanvasRef.current;
    if (!wc || !oc) return;
    const wCtx = wc.getContext('2d');
    wCtx.globalCompositeOperation = 'source-over';
    wCtx.clearRect(0, 0, wc.width, wc.height);
    wCtx.drawImage(oc, 0, 0);
    pushHistorySnapshot();
  };

  const getBrushCoords = (clientX, clientY) => {
    const wc = workCanvasRef.current;
    if (!wc) return null;
    const rect = wc.getBoundingClientRect();
    const scaleX = wc.width / Math.max(1, rect.width);
    const scaleY = wc.height / Math.max(1, rect.height);
    const offsetScreenY = offsetOn ? 42 : 0;
    return {
      x: (clientX - rect.left) * scaleX,
      y: (clientY - offsetScreenY - rect.top) * scaleY,
      radiusCanvas: (brushSize / 2) * scaleX,
      screenX: clientX,
      screenY: clientY - offsetScreenY,
      screenDiameter: brushSize
    };
  };

  const stampBrushSegment = (ctx, x0, y0, x1, y1, r) => {
    const dist = Math.hypot(x1 - x0, y1 - y0);
    const step = Math.max(1.5, r * 0.25);
    const count = Math.max(1, Math.ceil(dist / step));
    const innerStop = Math.max(0, Math.min(0.98, 1 - softness / 100));

    for (let i = 0; i <= count; i++) {
      const t = count === 0 ? 0 : i / count;
      const x = x0 + (x1 - x0) * t;
      const y = y0 + (y1 - y0) * t;

      if (softness <= 2) {
        ctx.fillStyle = 'rgba(0,0,0,1)';
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
      } else {
        const g = ctx.createRadialGradient(x, y, r * innerStop, x, y, r);
        g.addColorStop(0, 'rgba(0,0,0,1)');
        g.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  };

  const paintSegment = (p0, p1) => {
    const wc = workCanvasRef.current;
    const oc = origCanvasRef.current;
    const tc = tempCanvasRef.current;
    if (!wc || !oc || !tc) return;
    const wCtx = wc.getContext('2d');

    if (tool === 'erase') {
      wCtx.save();
      wCtx.globalCompositeOperation = 'destination-out';
      stampBrushSegment(wCtx, p0.x, p0.y, p1.x, p1.y, p1.radiusCanvas);
      wCtx.restore();
    } else if (tool === 'restore') {
      const tCtx = tc.getContext('2d');
      tCtx.save();
      tCtx.globalCompositeOperation = 'source-over';
      tCtx.clearRect(0, 0, tc.width, tc.height);
      stampBrushSegment(tCtx, p0.x, p0.y, p1.x, p1.y, p1.radiusCanvas);
      tCtx.globalCompositeOperation = 'source-in';
      tCtx.drawImage(oc, 0, 0);
      tCtx.restore();

      wCtx.save();
      wCtx.globalCompositeOperation = 'source-over';
      wCtx.drawImage(tc, 0, 0);
      wCtx.restore();
    }
  };

  const handleStageDown = (e) => {
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);

    if (tool === 'pan') {
      panRef.current = {
        startX: e.clientX,
        startY: e.clientY,
        origX: pan.x,
        origY: pan.y
      };
      return;
    }

    const pt = getBrushCoords(e.clientX, e.clientY);
    if (!pt) return;
    strokeRef.current = pt;
    setCursorHud({ x: pt.screenX, y: pt.screenY, d: pt.screenDiameter });
    paintSegment(pt, pt);
  };

  const handleStageMove = (e) => {
    if (tool === 'pan') {
      const p = panRef.current;
      if (!p) return;
      setPan({
        x: p.origX + (e.clientX - p.startX),
        y: p.origY + (e.clientY - p.startY)
      });
      return;
    }

    const prev = strokeRef.current;
    if (!prev) return;
    const next = getBrushCoords(e.clientX, e.clientY);
    if (!next) return;
    setCursorHud({ x: next.screenX, y: next.screenY, d: next.screenDiameter });
    paintSegment(prev, next);
    strokeRef.current = next;
  };

  const handleStageUp = () => {
    panRef.current = null;
    if (strokeRef.current) {
      strokeRef.current = null;
      setCursorHud(null);
      pushHistorySnapshot();
    }
  };

  const handleConfirm = () => {
    const wc = workCanvasRef.current;
    if (!wc) return onCancel();
    onApply(wc.toDataURL('image/png'));
  };

  const canUndo = histTick >= 0 && historyRef.current.length > 1;
  const canRedo = histTick >= 0 && futureRef.current.length > 0;

  return (
    <div className="px-crop-overlay">
      <div className="px-crop-topbar">
        <span>Pixel Eraser</span>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <button
            type="button"
            className="icon-btn"
            style={{ width: 28, height: 28, opacity: canUndo ? 1 : 0.4 }}
            disabled={!canUndo}
            onClick={handleUndo}
            title="Undo"
          >
            <Undo2 size={14} />
          </button>
          <button
            type="button"
            className="icon-btn"
            style={{ width: 28, height: 28, opacity: canRedo ? 1 : 0.4 }}
            disabled={!canRedo}
            onClick={handleRedo}
            title="Redo"
          >
            <Redo2 size={14} />
          </button>
          <button
            type="button"
            className="icon-btn"
            style={{ width: 28, height: 28 }}
            onClick={handleReset}
            title="Reset"
          >
            <RotateCcw size={14} />
          </button>
        </div>
      </div>

      <div
        ref={stageRef}
        className="px-crop-stage"
        style={{ position: 'relative' }}
        onPointerDown={handleStageDown}
        onPointerMove={handleStageMove}
        onPointerUp={handleStageUp}
        onPointerCancel={handleStageUp}
      >
        <div
          className="canvas-transparent-bg"
          style={{
            width: dispW,
            height: dispH,
            transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
            border: '1px solid rgba(255,255,255,0.2)',
            borderRadius: 6,
            overflow: 'hidden',
            pointerEvents: 'none'
          }}
        >
          <canvas
            ref={workCanvasRef}
            style={{ width: '100%', height: '100%', display: 'block' }}
          />
        </div>

        {cursorHud && (
          <div
            style={{
              position: 'fixed',
              left: cursorHud.x,
              top: cursorHud.y,
              width: cursorHud.d,
              height: cursorHud.d,
              transform: 'translate(-50%, -50%)',
              borderRadius: '50%',
              border: `2px solid ${tool === 'restore' ? '#4ade80' : '#f43f5e'}`,
              boxShadow: '0 0 0 1px rgba(0,0,0,0.6)',
              pointerEvents: 'none',
              zIndex: 240
            }}
          />
        )}
      </div>

      <div className="px-crop-bottom" style={{ padding: '8px 12px 10px' }}>
        <div className="px-mini-grid" style={{ justifyContent: 'space-between', marginBottom: 8 }}>
          <div style={{ display: 'flex', gap: 5 }}>
            <button
              type="button"
              className={`px-toggle-pill ${tool === 'erase' ? 'on' : ''}`}
              onClick={() => setTool('erase')}
            >
              <Eraser size={13} /> Erase
            </button>
            <button
              type="button"
              className={`px-toggle-pill ${tool === 'restore' ? 'on' : ''}`}
              onClick={() => setTool('restore')}
            >
              <Paintbrush size={13} /> Restore
            </button>
            <button
              type="button"
              className={`px-toggle-pill ${tool === 'pan' ? 'on' : ''}`}
              onClick={() => setTool('pan')}
            >
              <Move size={13} /> Pan
            </button>
          </div>

          <button
            type="button"
            className={`px-toggle-pill ${offsetOn ? 'on' : ''}`}
            onClick={() => setOffsetOn((v) => !v)}
            title="Finger Offset"
          >
            <Crosshair size={13} /> Offset
          </button>
        </div>

        <div className="slider-row" style={{ marginTop: 2 }}>
          <span style={{ minWidth: 68 }}>Size: {brushSize}px</span>
          <input type="range" min="6" max="72" value={brushSize} onChange={(e) => setBrushSize(Number(e.target.value))} />
        </div>

        <div className="slider-row" style={{ marginTop: 4, marginBottom: 8 }}>
          <span style={{ minWidth: 68 }}>Soft: {softness}%</span>
          <input type="range" min="0" max="100" value={softness} onChange={(e) => setSoftness(Number(e.target.value))} />
        </div>

        <div className="px-crop-actions-row">
          <button type="button" className="px-crop-bar-btn" onClick={() => setZoom((z) => Math.max(1, Number((z - 0.5).toFixed(1))))}>
            <ZoomOut size={17} />
          </button>
          <button
            type="button"
            className="px-crop-bar-btn"
            onClick={() => { setZoom(1); setPan({ x: 0, y: 0 }); }}
            style={{ fontSize: 11, fontWeight: 700 }}
          >
            {zoom}x
          </button>
          <button type="button" className="px-crop-bar-btn" onClick={() => setZoom((z) => Math.min(4, Number((z + 0.5).toFixed(1))))}>
            <ZoomIn size={17} />
          </button>
          <div style={{ display: 'flex' }}>
            <button type="button" className="px-crop-bar-btn" style={{ flex: 1, color: '#fda4af' }} onClick={onCancel}>
              <X size={20} />
            </button>
            <button type="button" className="px-crop-bar-btn" style={{ flex: 1, color: '#38bdf8' }} onClick={handleConfirm}>
              <Check size={20} />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
