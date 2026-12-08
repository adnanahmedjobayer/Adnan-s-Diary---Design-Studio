import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BookmarkPlus, Check, Circle, Copy, Edit3, Pipette, Square, X
} from 'lucide-react';
import {
  formatColorOutput,
  formatHex6,
  formatHex8,
  getColorHarmonies,
  hsvToRgb,
  parseAnyColor,
  rgbToHsl,
  rgbToHsv,
  sampleCurrentCanvas,
  saveUserSolid
} from './colorPalette';
import { showToast } from '../utils/mediaCache';
import './ColorStudio.css';

const CANVAS_SIZE = 196;
const RING_OUTER = 95;
const RING_INNER = 77;
const SQ_HALF = 50;
const FORMATS = ['hex8', 'rgba', 'hsla'];
let cachedWheelCanvas = null;
let cachedRingCanvas = null;

function toHsvState(colorStr, allowAlpha) {
  const parsed = parseAnyColor(colorStr) || { r: 255, g: 193, b: 7, a: 1 };
  const hsv = rgbToHsv(parsed.r, parsed.g, parsed.b);
  return {
    h: hsv.h,
    s: hsv.s,
    v: hsv.v,
    a: allowAlpha ? parsed.a : 1
  };
}

export default function ColorPickerModal({
  initialColor = '#ffc107',
  allowAlpha = true,
  showSaveBtn = false,
  onCancel,
  onApply
}) {
  const [hsv, setHsv] = useState(() => toHsvState(initialColor, allowAlpha));
  const [mode, setMode] = useState('wheel');
  const [fmtIdx, setFmtIdx] = useState(0);
  const [editing, setEditing] = useState(false);
  const [draftCode, setDraftCode] = useState('');
  const [copied, setCopied] = useState(false);
  const [savedFlag, setSavedFlag] = useState(false);

  const [eyeSnap, setEyeSnap] = useState(null);
  const [loupe, setLoupe] = useState(null);

  const pickerCanvasRef = useRef(null);
  const dragModeRef = useRef(null);
  const trackDragRef = useRef(null);
  const snapImgRef = useRef(null);
  const loupeCanvasRef = useRef(null);
  const eyeSampleRef = useRef(null);

  const rgb = useMemo(() => hsvToRgb(hsv.h, hsv.s, hsv.v), [hsv.h, hsv.s, hsv.v]);
  const hsl = useMemo(() => rgbToHsl(rgb.r, rgb.g, rgb.b), [rgb.r, rgb.g, rgb.b]);
  const hueRgb = useMemo(() => hsvToRgb(hsv.h, 100, 100), [hsv.h]);
  const pureHex = useMemo(() => formatHex6(hueRgb.r, hueRgb.g, hueRgb.b), [hueRgb.r, hueRgb.g, hueRgb.b]);
  const solidHex = useMemo(() => formatHex6(rgb.r, rgb.g, rgb.b), [rgb.r, rgb.g, rgb.b]);
  const cssValue = useMemo(
    () => formatColorOutput(rgb.r, rgb.g, rgb.b, allowAlpha ? hsv.a : 1),
    [rgb.r, rgb.g, rgb.b, hsv.a, allowAlpha]
  );

  const codeString = useMemo(() => {
    const fmt = FORMATS[fmtIdx];
    const alphaPct = Math.round(hsv.a * 100);
    if (fmt === 'rgba') return `${rgb.r}, ${rgb.g}, ${rgb.b}, ${alphaPct}%`;
    if (fmt === 'hsla') return `${hsl.h}°, ${hsl.s}%, ${hsl.l}%, ${alphaPct}%`;
    return formatHex8(rgb.r, rgb.g, rgb.b, allowAlpha ? hsv.a : 1);
  }, [fmtIdx, rgb.r, rgb.g, rgb.b, hsl.h, hsl.s, hsl.l, hsv.a, allowAlpha]);

  const harmonies = useMemo(
    () => getColorHarmonies(hsv.h, hsv.s, hsv.v),
    [hsv.h, hsv.s, hsv.v]
  );

  const ensureWheelCache = (dpr) => {
    const px = Math.round(CANVAS_SIZE * dpr);
    if (cachedWheelCanvas && cachedWheelCanvas.width === px) {
      return cachedWheelCanvas;
    }
    const off = document.createElement('canvas');
    off.width = px;
    off.height = px;
    const oCtx = off.getContext('2d');
    const img = oCtx.createImageData(px, px);
    const data = img.data;
    const cx = px / 2;
    const cy = px / 2;
    const r = (CANVAS_SIZE / 2 - 4) * dpr;

    for (let y = 0; y < px; y++) {
      for (let x = 0; x < px; x++) {
        const dx = x - cx;
        const dy = y - cy;
        const dist = Math.hypot(dx, dy);
        if (dist > r + dpr) continue;
        let deg = (Math.atan2(dy, dx) * 180) / Math.PI;
        if (deg < 0) deg += 360;
        const sat = Math.min(100, (dist / r) * 100);
        const c = hsvToRgb(deg, sat, 100);
        const idx = (y * px + x) * 4;
        data[idx] = c.r;
        data[idx + 1] = c.g;
        data[idx + 2] = c.b;
        const edgeAlpha = dist > r - dpr ? Math.max(0, Math.min(1, (r + dpr - dist) / (dpr * 2))) : 1;
        data[idx + 3] = Math.round(255 * edgeAlpha);
      }
    }
    oCtx.putImageData(img, 0, 0);
    cachedWheelCanvas = off;
    return off;
  };

  const ensureRingCache = (dpr) => {
    const px = Math.round(CANVAS_SIZE * dpr);
    if (cachedRingCanvas && cachedRingCanvas.width === px) {
      return cachedRingCanvas;
    }
    const off = document.createElement('canvas');
    off.width = px;
    off.height = px;
    const oCtx = off.getContext('2d');
    const img = oCtx.createImageData(px, px);
    const data = img.data;
    const cx = px / 2;
    const cy = px / 2;
    const rOut = RING_OUTER * dpr;
    const rIn = RING_INNER * dpr;

    for (let y = 0; y < px; y++) {
      for (let x = 0; x < px; x++) {
        const dx = x - cx;
        const dy = y - cy;
        const dist = Math.hypot(dx, dy);
        if (dist < rIn - dpr || dist > rOut + dpr) continue;
        let deg = (Math.atan2(dy, dx) * 180) / Math.PI;
        if (deg < 0) deg += 360;
        const c = hsvToRgb(deg, 100, 100);
        const idx = (y * px + x) * 4;
        data[idx] = c.r;
        data[idx + 1] = c.g;
        data[idx + 2] = c.b;
        let alpha = 1;
        if (dist > rOut - dpr) alpha = Math.max(0, Math.min(1, (rOut + dpr - dist) / (dpr * 2)));
        else if (dist < rIn + dpr) alpha = Math.max(0, Math.min(1, (dist - (rIn - dpr)) / (dpr * 2)));
        data[idx + 3] = Math.round(255 * alpha);
      }
    }
    oCtx.putImageData(img, 0, 0);
    cachedRingCanvas = off;
    return off;
  };

  useEffect(() => {
    const canvas = pickerCanvasRef.current;
    if (!canvas) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const px = Math.round(CANVAS_SIZE * dpr);
    if (canvas.width !== px || canvas.height !== px) {
      canvas.width = px;
      canvas.height = px;
    }
    const ctx = canvas.getContext('2d');
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, px, px);

    const cx = CANVAS_SIZE / 2;
    const cy = CANVAS_SIZE / 2;

    if (mode === 'wheel') {
      const wheel = ensureWheelCache(dpr);
      ctx.drawImage(wheel, 0, 0);
      ctx.scale(dpr, dpr);
      const r = CANVAS_SIZE / 2 - 4;
      const rad = (hsv.h * Math.PI) / 180;
      const d = (hsv.s / 100) * r;
      const pxPos = cx + Math.cos(rad) * d;
      const pyPos = cy + Math.sin(rad) * d;

      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(255,255,255,0.22)';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(pxPos, pyPos, 7, 0, Math.PI * 2);
      ctx.fillStyle = solidHex;
      ctx.fill();
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = '#ffffff';
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(pxPos, pyPos, 8.5, 0, Math.PI * 2);
      ctx.lineWidth = 1;
      ctx.strokeStyle = 'rgba(0,0,0,0.6)';
      ctx.stroke();
    } else {
      const ring = ensureRingCache(dpr);
      ctx.drawImage(ring, 0, 0);
      ctx.scale(dpr, dpr);

      const x0 = cx - SQ_HALF;
      const y0 = cy - SQ_HALF;
      const sqSize = SQ_HALF * 2;

      ctx.save();
      ctx.beginPath();
      ctx.rect(x0, y0, sqSize, sqSize);
      ctx.clip();

      ctx.fillStyle = pureHex;
      ctx.fillRect(x0, y0, sqSize, sqSize);

      const gSat = ctx.createLinearGradient(x0, y0, x0 + sqSize, y0);
      gSat.addColorStop(0, 'rgba(255,255,255,1)');
      gSat.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = gSat;
      ctx.fillRect(x0, y0, sqSize, sqSize);

      const gVal = ctx.createLinearGradient(x0, y0, x0, y0 + sqSize);
      gVal.addColorStop(0, 'rgba(0,0,0,0)');
      gVal.addColorStop(1, 'rgba(0,0,0,1)');
      ctx.fillStyle = gVal;
      ctx.fillRect(x0, y0, sqSize, sqSize);
      ctx.restore();

      ctx.strokeStyle = 'rgba(255,255,255,0.25)';
      ctx.lineWidth = 1;
      ctx.strokeRect(x0, y0, sqSize, sqSize);

      const hRad = (hsv.h * Math.PI) / 180;
      const rMid = (RING_OUTER + RING_INNER) / 2;
      const hx = cx + Math.cos(hRad) * rMid;
      const hy = cy + Math.sin(hRad) * rMid;
      ctx.beginPath();
      ctx.arc(hx, hy, 6.5, 0, Math.PI * 2);
      ctx.fillStyle = pureHex;
      ctx.fill();
      ctx.lineWidth = 2.2;
      ctx.strokeStyle = '#ffffff';
      ctx.stroke();

      const sx = x0 + (hsv.s / 100) * sqSize;
      const sy = y0 + ((100 - hsv.v) / 100) * sqSize;
      ctx.beginPath();
      ctx.arc(sx, sy, 6.5, 0, Math.PI * 2);
      ctx.fillStyle = solidHex;
      ctx.fill();
      ctx.lineWidth = 2.2;
      ctx.strokeStyle = '#ffffff';
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(sx, sy, 8, 0, Math.PI * 2);
      ctx.lineWidth = 1;
      ctx.strokeStyle = 'rgba(0,0,0,0.65)';
      ctx.stroke();
    }
  }, [mode, hsv.h, hsv.s, hsv.v, pureHex, solidHex]);

  const updateFromCanvas = (clientX, clientY, isStart) => {
    const canvas = pickerCanvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const x = ((clientX - rect.left) / rect.width) * CANVAS_SIZE;
    const y = ((clientY - rect.top) / rect.height) * CANVAS_SIZE;
    const cx = CANVAS_SIZE / 2;
    const cy = CANVAS_SIZE / 2;
    const dx = x - cx;
    const dy = y - cy;
    const dist = Math.hypot(dx, dy);

    if (mode === 'wheel') {
      const r = CANVAS_SIZE / 2 - 4;
      let deg = (Math.atan2(dy, dx) * 180) / Math.PI;
      if (deg < 0) deg += 360;
      const sat = Math.max(0, Math.min(100, (dist / r) * 100));
      setHsv((prev) => ({ ...prev, h: deg, s: sat }));
      return;
    }

    if (isStart) {
      dragModeRef.current = dist >= RING_INNER - 4 ? 'ring' : 'square';
    }

    if (dragModeRef.current === 'ring') {
      let deg = (Math.atan2(dy, dx) * 180) / Math.PI;
      if (deg < 0) deg += 360;
      setHsv((prev) => ({ ...prev, h: deg }));
    } else {
      const x0 = cx - SQ_HALF;
      const y0 = cy - SQ_HALF;
      const sqSize = SQ_HALF * 2;
      const s = Math.max(0, Math.min(100, ((x - x0) / sqSize) * 100));
      const v = Math.max(0, Math.min(100, (1 - (y - y0) / sqSize) * 100));
      setHsv((prev) => ({ ...prev, s, v }));
    }
  };

  const handleSliderUpdate = (clientX, el, key) => {
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const t = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    setHsv((prev) => ({
      ...prev,
      [key]: key === 'a' ? Number(t.toFixed(2)) : Number((t * 100).toFixed(1))
    }));
  };

  const handleCopyCode = async () => {
    try {
      await navigator.clipboard?.writeText(codeString);
      setCopied(true);
      setTimeout(() => setCopied(false), 1200);
    } catch {}
  };

  const handleStartEdit = () => {
    setDraftCode(cssValue);
    setEditing(true);
  };

  const handleEditChange = (val) => {
    setDraftCode(val);
    const parsed = parseAnyColor(val);
    if (parsed) {
      const nextHsv = rgbToHsv(parsed.r, parsed.g, parsed.b);
      setHsv({
        h: nextHsv.h,
        s: nextHsv.s,
        v: nextHsv.v,
        a: allowAlpha ? parsed.a : 1
      });
    }
  };

  const handleSaveSwatch = () => {
    saveUserSolid(cssValue);
    setSavedFlag(true);
    setTimeout(() => setSavedFlag(false), 1200);
  };

  const handleOpenEyedropper = async () => {
    const canvas = await sampleCurrentCanvas();
    if (!canvas) {
      showToast('Unable to sample canvas', 'error');
      return;
    }
    setEyeSnap({
      url: canvas.toDataURL('image/png'),
      canvas
    });
  };

  const updateEyedropperAt = (clientX, clientY) => {
    const imgEl = snapImgRef.current;
    const snap = eyeSnap?.canvas;
    if (!imgEl || !snap) return;
    const rect = imgEl.getBoundingClientRect();
    const rx = Math.max(0, Math.min(0.999, (clientX - rect.left) / rect.width));
    const ry = Math.max(0, Math.min(0.999, (clientY - rect.top) / rect.height));
    const px = Math.floor(rx * snap.width);
    const py = Math.floor(ry * snap.height);

    const [r, g, b] = snap.getContext('2d').getImageData(px, py, 1, 1).data;
    const hex = formatHex6(r, g, b);
    eyeSampleRef.current = { r, g, b };

    const clampedX = Math.max(40, Math.min(window.innerWidth - 40, clientX));
    const clampedY = Math.max(88, clientY - 28);
    setLoupe({ x: clampedX, y: clampedY, px, py, hex });
  };

  useEffect(() => {
    if (!loupe || !eyeSnap?.canvas || !loupeCanvasRef.current) return;
    const lc = loupeCanvasRef.current;
    const lCtx = lc.getContext('2d');
    const src = eyeSnap.canvas;
    const patch = 13;
    const half = Math.floor(patch / 2);
    lCtx.imageSmoothingEnabled = false;
    lCtx.fillStyle = '#0f172a';
    lCtx.fillRect(0, 0, lc.width, lc.height);
    lCtx.drawImage(
      src,
      loupe.px - half,
      loupe.py - half,
      patch,
      patch,
      0,
      0,
      lc.width,
      lc.height
    );
    const cell = lc.width / patch;
    const mid = half * cell;
    lCtx.strokeStyle = '#ffffff';
    lCtx.lineWidth = 1.5;
    lCtx.strokeRect(mid, mid, cell, cell);
  }, [loupe, eyeSnap]);

  const finishEyedropper = () => {
    if (eyeSampleRef.current) {
      const { r, g, b } = eyeSampleRef.current;
      const nextHsv = rgbToHsv(r, g, b);
      setHsv((prev) => ({ ...prev, h: nextHsv.h, s: nextHsv.s, v: nextHsv.v }));
    }
    eyeSampleRef.current = null;
    setLoupe(null);
    setEyeSnap(null);
  };

  const satStartRgb = hsvToRgb(hsv.h, 0, hsv.v);
  const satEndRgb = hsvToRgb(hsv.h, 100, hsv.v);
  const satStartHex = formatHex6(satStartRgb.r, satStartRgb.g, satStartRgb.b);
  const satEndHex = formatHex6(satEndRgb.r, satEndRgb.g, satEndRgb.b);

  const valEndRgb = hsvToRgb(hsv.h, hsv.s, 100);
  const valEndHex = formatHex6(valEndRgb.r, valEndRgb.g, valEndRgb.b);

  const fmtLabel = FORMATS[fmtIdx].toUpperCase();

  return (
    <div className="modal-backdrop" style={{ zIndex: 245, padding: 12 }} onClick={onCancel}>
      <div className="cp-card" onClick={(e) => e.stopPropagation()}>
        <div className="cp-top">
          <div className="cp-split-preview cp-checker">
            <button
              type="button"
              className="cp-split-half"
              style={{ background: initialColor }}
              onClick={() => setHsv(toHsvState(initialColor, allowAlpha))}
              title="Reset"
            />
            <div className="cp-split-half" style={{ background: cssValue, cursor: 'default' }} />
          </div>

          <div className="cp-top-tools">
            <button
              type="button"
              className={`cp-icon-pill ${mode === 'square' ? 'active' : ''}`}
              onClick={() => setMode((m) => (m === 'wheel' ? 'square' : 'wheel'))}
              title="Mode"
            >
              {mode === 'wheel' ? <Square size={13} /> : <Circle size={13} />}
              <span>{mode === 'wheel' ? 'Box' : 'Wheel'}</span>
            </button>

            {showSaveBtn && (
              <button
                type="button"
                className={`cp-icon-pill ${savedFlag ? 'active' : ''}`}
                onClick={handleSaveSwatch}
                title="Save Swatch"
              >
                {savedFlag ? <Check size={13} /> : <BookmarkPlus size={13} />}
              </button>
            )}

            <button
              type="button"
              className="cp-icon-pill"
              onClick={handleOpenEyedropper}
              title="Pick"
            >
              <Pipette size={13} />
            </button>
          </div>
        </div>

        <div className="cp-code-bar">
          <button
            type="button"
            className="cp-fmt-btn"
            onClick={() => setFmtIdx((i) => (i + 1) % FORMATS.length)}
            title="Switch Format"
          >
            {fmtLabel}
          </button>

          {editing ? (
            <input
              type="text"
              autoFocus
              className="cp-code-input"
              value={draftCode}
              onChange={(e) => handleEditChange(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === 'Escape') setEditing(false);
              }}
              placeholder="#RRGGBBAA / rgba()"
            />
          ) : (
            <button
              type="button"
              className="cp-code-text"
              onClick={() => setFmtIdx((i) => (i + 1) % FORMATS.length)}
            >
              {codeString}
            </button>
          )}

          <button type="button" className="cp-mini-btn" onClick={handleCopyCode} title="Copy">
            {copied ? <Check size={13} color="#4ade80" /> : <Copy size={13} />}
          </button>

          <button
            type="button"
            className="cp-mini-btn"
            onClick={() => (editing ? setEditing(false) : handleStartEdit())}
            title="Edit"
          >
            {editing ? <Check size={13} color="#38bdf8" /> : <Edit3 size={13} />}
          </button>
        </div>

        <div className="cp-canvas-wrap">
          <canvas
            ref={pickerCanvasRef}
            className="cp-picker-canvas"
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId);
              updateFromCanvas(e.clientX, e.clientY, true);
            }}
            onPointerMove={(e) => {
              if (e.buttons === 0 && e.pointerType === 'mouse') return;
              if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                updateFromCanvas(e.clientX, e.clientY, false);
              }
            }}
            onPointerUp={() => {
              dragModeRef.current = null;
            }}
          />
        </div>

        <div className="cp-sliders">
          <div className="cp-slider-row">
            <span className="cp-slider-tag">S</span>
            <div
              className="cp-track"
              onPointerDown={(e) => {
                trackDragRef.current = e.currentTarget;
                e.currentTarget.setPointerCapture(e.pointerId);
                handleSliderUpdate(e.clientX, e.currentTarget, 's');
              }}
              onPointerMove={(e) => {
                if (trackDragRef.current === e.currentTarget) {
                  handleSliderUpdate(e.clientX, e.currentTarget, 's');
                }
              }}
              onPointerUp={() => { trackDragRef.current = null; }}
            >
              <div
                className="cp-track-fill"
                style={{ background: `linear-gradient(90deg, ${satStartHex}, ${satEndHex})` }}
              />
              <div
                className="cp-thumb"
                style={{ left: `${hsv.s}%`, background: solidHex }}
              />
            </div>
            <span className="cp-slider-val">{Math.round(hsv.s)}%</span>
          </div>

          <div className="cp-slider-row">
            <span className="cp-slider-tag">V</span>
            <div
              className="cp-track"
              onPointerDown={(e) => {
                trackDragRef.current = e.currentTarget;
                e.currentTarget.setPointerCapture(e.pointerId);
                handleSliderUpdate(e.clientX, e.currentTarget, 'v');
              }}
              onPointerMove={(e) => {
                if (trackDragRef.current === e.currentTarget) {
                  handleSliderUpdate(e.clientX, e.currentTarget, 'v');
                }
              }}
              onPointerUp={() => { trackDragRef.current = null; }}
            >
              <div
                className="cp-track-fill"
                style={{ background: `linear-gradient(90deg, #000000, ${valEndHex})` }}
              />
              <div
                className="cp-thumb"
                style={{ left: `${hsv.v}%`, background: solidHex }}
              />
            </div>
            <span className="cp-slider-val">{Math.round(hsv.v)}%</span>
          </div>

          {allowAlpha && (
            <div className="cp-slider-row">
              <span className="cp-slider-tag">A</span>
              <div
                className="cp-track cp-checker"
                onPointerDown={(e) => {
                  trackDragRef.current = e.currentTarget;
                  e.currentTarget.setPointerCapture(e.pointerId);
                  handleSliderUpdate(e.clientX, e.currentTarget, 'a');
                }}
                onPointerMove={(e) => {
                  if (trackDragRef.current === e.currentTarget) {
                    handleSliderUpdate(e.clientX, e.currentTarget, 'a');
                  }
                }}
                onPointerUp={() => { trackDragRef.current = null; }}
              >
                <div
                  className="cp-track-fill"
                  style={{
                    background: `linear-gradient(90deg, rgba(${rgb.r},${rgb.g},${rgb.b},0), rgb(${rgb.r},${rgb.g},${rgb.b}))`
                  }}
                />
                <div
                  className="cp-thumb"
                  style={{ left: `${hsv.a * 100}%`, background: cssValue }}
                />
              </div>
              <span className="cp-slider-val">{Math.round(hsv.a * 100)}%</span>
            </div>
          )}
        </div>

        <div className="cp-harmony-row">
          {harmonies.map((item) => (
            <button
              key={item.hex}
              type="button"
              className={`cp-harmony-dot ${solidHex.toLowerCase() === item.hex ? 'active' : ''}`}
              style={{ background: item.hex }}
              onClick={() => setHsv((prev) => ({ ...prev, h: item.h, s: item.s, v: item.v }))}
            />
          ))}
        </div>

        <div className="cp-actions">
          <button type="button" className="btn-secondary" onClick={onCancel}>
            CANCEL
          </button>
          <button
            type="button"
            className="btn-primary"
            style={{ background: '#0284c7' }}
            onClick={() => onApply?.(cssValue)}
          >
            OK
          </button>
        </div>
      </div>

      {eyeSnap && (
        <div
          className="modal-backdrop"
          style={{ zIndex: 255 }}
          onClick={(e) => {
            e.stopPropagation();
            setEyeSnap(null);
            setLoupe(null);
          }}
        >
          <div
            className="modal-card"
            style={{ textAlign: 'center', maxWidth: 360, padding: 12 }}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
              <span style={{ fontSize: 12, fontWeight: 700 }}>Drag to pick color</span>
              <button
                type="button"
                className="layer-close-btn"
                onClick={() => {
                  setEyeSnap(null);
                  setLoupe(null);
                }}
              >
                <X size={14} />
              </button>
            </div>

            <div className="cp-eye-stage">
              <img
                ref={snapImgRef}
                src={eyeSnap.url}
                alt="Sample"
                draggable={false}
                onPointerDown={(e) => {
                  e.currentTarget.setPointerCapture(e.pointerId);
                  updateEyedropperAt(e.clientX, e.clientY);
                }}
                onPointerMove={(e) => {
                  if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                    updateEyedropperAt(e.clientX, e.clientY);
                  }
                }}
                onPointerUp={finishEyedropper}
                onPointerCancel={() => {
                  setLoupe(null);
                  eyeSampleRef.current = null;
                }}
                style={{
                  maxWidth: '100%',
                  maxHeight: '62dvh',
                  borderRadius: 10,
                  border: '1px solid rgba(255,255,255,0.2)',
                  cursor: 'crosshair',
                  display: 'block',
                  touchAction: 'none'
                }}
              />
            </div>

            {loupe && (
              <div className="cp-loupe" style={{ left: loupe.x, top: loupe.y }}>
                <canvas
                  ref={loupeCanvasRef}
                  width={74}
                  height={74}
                  style={{ width: '100%', height: '100%', display: 'block' }}
                />
                <span className="cp-loupe-badge">{loupe.hex.toUpperCase()}</span>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
