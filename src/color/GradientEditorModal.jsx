import React, { useMemo, useRef, useState } from 'react';
import {
  Plus, Minus, ChevronLeft, ChevronRight, ArrowLeftRight, PaintBucket
} from 'lucide-react';
import { formatColorOutput, parseAnyColor, parseGradientCss } from './colorPalette';
import ColorPickerModal from './ColorPickerModal';
import './ColorStudio.css';

const uid = () => Math.random().toString(36).slice(2, 8);

const PRESET_DIRS = [
  { id: 'lr', type: 'linear', sx: 0, sy: 50, ex: 100, ey: 50, bg: 'linear-gradient(90deg, #e0f2fe, #0369a1)' },
  { id: 'tb', type: 'linear', sx: 50, sy: 0, ex: 50, ey: 100, bg: 'linear-gradient(180deg, #e0f2fe, #0369a1)' },
  { id: 'diag', type: 'linear', sx: 0, sy: 0, ex: 100, ey: 100, bg: 'linear-gradient(135deg, #e0f2fe, #0369a1)' },
  { id: 'rad-c', type: 'radial', sx: 50, sy: 50, ex: 92, ey: 50, bg: 'radial-gradient(circle at 50% 50%, #e0f2fe, #0369a1)' },
  { id: 'rad-inv', type: 'radial', sx: 50, sy: 50, ex: 92, ey: 50, invert: true, bg: 'radial-gradient(circle at 50% 50%, #0369a1, #bae6fd)' },
  { id: 'rad-tl', type: 'radial', sx: 22, sy: 22, ex: 88, ey: 88, bg: 'radial-gradient(circle at 22% 22%, #e0f2fe, #0369a1)' }
];

function buildInitialState(initialGradient) {
  const parsed = initialGradient ? parseGradientCss(initialGradient) : null;
  if (parsed && parsed.stops.length >= 2) {
    const stops = parsed.stops.map((s) => ({
      id: uid(),
      color: s.color,
      pos: Math.max(0, Math.min(100, Math.round(s.pos)))
    }));
    if (parsed.type === 'radial') {
      return {
        type: 'radial',
        startPt: { x: parsed.cx ?? 50, y: parsed.cy ?? 50 },
        endPt: { x: Math.min(96, (parsed.cx ?? 50) + 42), y: parsed.cy ?? 50 },
        stops
      };
    }
    const rad = (((parsed.angle ?? 90) - 90) * Math.PI) / 180;
    const dx = Math.cos(rad) * 48;
    const dy = Math.sin(rad) * 48;
    return {
      type: 'linear',
      startPt: { x: Math.round(50 - dx), y: Math.round(50 - dy) },
      endPt: { x: Math.round(50 + dx), y: Math.round(50 + dy) },
      stops
    };
  }

  return {
    type: 'linear',
    startPt: { x: 0, y: 50 },
    endPt: { x: 100, y: 50 },
    stops: [
      { id: uid(), color: '#0f172a', pos: 0 },
      { id: uid(), color: '#38bdf8', pos: 100 }
    ]
  };
}

export default function GradientEditorModal({ initialGradient, onCancel, onApply }) {
  const init = useMemo(() => buildInitialState(initialGradient), [initialGradient]);
  const [gradType, setGradType] = useState(init.type);
  const [startPt, setStartPt] = useState(init.startPt);
  const [endPt, setEndPt] = useState(init.endPt);
  const [stops, setStops] = useState(init.stops);
  const [activeId, setActiveId] = useState(init.stops[init.stops.length - 1]?.id || init.stops[0]?.id);
  const [activePreset, setActivePreset] = useState(init.type === 'radial' ? 'rad-c' : 'lr');
  const [colorModalOpen, setColorModalOpen] = useState(false);

  const previewRef = useRef(null);
  const barRef = useRef(null);
  const alphaTrackRef = useRef(null);
  const dragTargetRef = useRef(null);

  const sortedStops = useMemo(
    () => [...stops].sort((a, b) => a.pos - b.pos),
    [stops]
  );

  const computedGradient = useMemo(() => {
    const dx = endPt.x - startPt.x;
    const dy = endPt.y - startPt.y;
    const len = Math.hypot(dx, dy) || 1;

    if (gradType === 'radial') {
      const cx = Math.round(startPt.x);
      const cy = Math.round(startPt.y);
      const maxR = Math.hypot(Math.max(cx, 100 - cx), Math.max(cy, 100 - cy)) || 70.7;
      const spread = Math.max(0.15, Math.min(1, len / maxR));
      const mapped = sortedStops.map((s) => ({
        color: s.color,
        pos: Math.max(0, Math.min(100, Math.round(s.pos * spread)))
      }));
      const stopStr = mapped.map((s) => `${s.color} ${s.pos}%`).join(', ');
      return {
        type: 'radial',
        cx,
        cy,
        angle: 135,
        stops: mapped,
        css: `radial-gradient(circle at ${cx}% ${cy}%, ${stopStr})`
      };
    }

    const angle = Math.round(((Math.atan2(dy, dx) * 180) / Math.PI + 90 + 360) % 360);
    const dirX = dx / len;
    const dirY = dy / len;
    const halfCss = 50 * (Math.abs(dirX) + Math.abs(dirY)) || 50;
    const sProj = (startPt.x - 50) * dirX + (startPt.y - 50) * dirY;
    const eProj = (endPt.x - 50) * dirX + (endPt.y - 50) * dirY;
    const p0 = 50 + (sProj / halfCss) * 50;
    const p1 = 50 + (eProj / halfCss) * 50;

    const mapped = sortedStops.map((s) => ({
      color: s.color,
      pos: Math.max(0, Math.min(100, Math.round(p0 + (s.pos / 100) * (p1 - p0))))
    }));
    const stopStr = mapped.map((s) => `${s.color} ${s.pos}%`).join(', ');

    return {
      type: 'linear',
      angle,
      cx: 50,
      cy: 50,
      stops: mapped,
      css: `linear-gradient(${angle}deg, ${stopStr})`
    };
  }, [gradType, startPt, endPt, sortedStops]);

  const activeStop = stops.find((s) => s.id === activeId) || stops[0];
  const activeParsed = useMemo(
    () => parseAnyColor(activeStop?.color || '#ffffff') || { r: 255, g: 255, b: 255, a: 1 },
    [activeStop?.color]
  );

  const handlePresetClick = (p) => {
    setActivePreset(p.id);
    setGradType(p.type);
    setStartPt({ x: p.sx, y: p.sy });
    setEndPt({ x: p.ex, y: p.ey });
    if (p.invert) {
      setStops((prev) => prev.map((s) => ({ ...s, pos: 100 - s.pos })));
    }
  };

  const handleSwitchMode = (nextType) => {
    setGradType(nextType);
    if (nextType === 'radial') {
      setStartPt({ x: 50, y: 50 });
      setEndPt({ x: 92, y: 50 });
      setActivePreset('rad-c');
    } else {
      setStartPt({ x: 0, y: 50 });
      setEndPt({ x: 100, y: 50 });
      setActivePreset('lr');
    }
  };

  const handlePreviewPointerDown = (e, target) => {
    e.stopPropagation();
    dragTargetRef.current = { kind: target };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePreviewPointerMove = (e) => {
    const dt = dragTargetRef.current;
    if (!dt || (dt.kind !== 'start' && dt.kind !== 'end') || !previewRef.current) return;
    const rect = previewRef.current.getBoundingClientRect();
    const x = Math.round(Math.max(0, Math.min(100, ((e.clientX - rect.left) / rect.width) * 100)));
    const y = Math.round(Math.max(0, Math.min(100, ((e.clientY - rect.top) / rect.height) * 100)));
    if (dt.kind === 'start') setStartPt({ x, y });
    else setEndPt({ x, y });
  };

  const handleBarPointerDown = (e, stopId) => {
    e.stopPropagation();
    setActiveId(stopId);
    dragTargetRef.current = { kind: 'stop', id: stopId };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handleBarPointerMove = (e) => {
    const dt = dragTargetRef.current;
    if (!dt || dt.kind !== 'stop' || !barRef.current) return;
    const rect = barRef.current.getBoundingClientRect();
    const pos = Math.round(Math.max(0, Math.min(100, ((e.clientX - rect.left) / rect.width) * 100)));
    setStops((prev) => prev.map((s) => (s.id === dt.id ? { ...s, pos } : s)));
  };

  const handleAlphaTrackMove = (clientX) => {
    if (!alphaTrackRef.current || !activeStop) return;
    const rect = alphaTrackRef.current.getBoundingClientRect();
    const nextAlpha = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    const nextColor = formatColorOutput(activeParsed.r, activeParsed.g, activeParsed.b, nextAlpha);
    setStops((prev) => prev.map((s) => (s.id === activeStop.id ? { ...s, color: nextColor } : s)));
  };

  const handleFadeZero = () => {
    if (!activeStop) return;
    const sIdx = sortedStops.findIndex((s) => s.id === activeStop.id);
    const neighborCandidates = [
      sortedStops[sIdx - 1],
      sortedStops[sIdx + 1],
      ...sortedStops
    ].filter((s) => s && s.id !== activeStop.id);

    let baseRgb = activeParsed;
    for (const nb of neighborCandidates) {
      const p = parseAnyColor(nb.color);
      if (p && p.a > 0.15) {
        baseRgb = p;
        break;
      }
    }
    const nextColor = formatColorOutput(baseRgb.r, baseRgb.g, baseRgb.b, 0);
    setStops((prev) => prev.map((s) => (s.id === activeStop.id ? { ...s, color: nextColor } : s)));
  };

  const endDrag = () => {
    dragTargetRef.current = null;
  };

  const handleAddStop = () => {
    const idx = sortedStops.findIndex((s) => s.id === activeStop?.id);
    let newPos = 50;
    if (idx !== -1 && sortedStops.length >= 2) {
      const next = sortedStops[idx + 1] || sortedStops[idx - 1];
      newPos = Math.round((sortedStops[idx].pos + next.pos) / 2);
    }
    const newStop = {
      id: uid(),
      color: activeStop?.color || '#38bdf8',
      pos: newPos
    };
    setStops((prev) => [...prev, newStop]);
    setActiveId(newStop.id);
  };

  const handleRemoveStop = () => {
    if (stops.length <= 2) return;
    const remaining = stops.filter((s) => s.id !== activeId);
    setStops(remaining);
    setActiveId(remaining[0].id);
  };

  const handleNudgeStop = (delta) => {
    if (!activeStop) return;
    setStops((prev) =>
      prev.map((s) =>
        s.id === activeStop.id ? { ...s, pos: Math.max(0, Math.min(100, s.pos + delta)) } : s
      )
    );
  };

  const handleReverseStops = () => {
    setStops((prev) => prev.map((s) => ({ ...s, pos: 100 - s.pos })));
  };

  const updateActiveStopColor = (nextColor) => {
    if (!activeStop) return;
    setStops((prev) => prev.map((s) => (s.id === activeStop.id ? { ...s, color: nextColor } : s)));
  };

  const rampCss = `linear-gradient(90deg, ${sortedStops.map((s) => `${s.color} ${s.pos}%`).join(', ')})`;

  return (
    <div className="modal-backdrop" style={{ zIndex: 230, padding: 10 }} onClick={onCancel}>
      <div className="cp-card" style={{ maxWidth: 368 }} onClick={(e) => e.stopPropagation()}>
        <div className="ge-head">
          <span style={{ fontSize: 13, fontWeight: 800, color: '#f8fafc' }}>
            Gradient Studio
          </span>
          <div className="ge-seg">
            <button
              type="button"
              className={`ge-seg-btn ${gradType === 'linear' ? 'active' : ''}`}
              onClick={() => handleSwitchMode('linear')}
            >
              Linear
            </button>
            <button
              type="button"
              className={`ge-seg-btn ${gradType === 'radial' ? 'active' : ''}`}
              onClick={() => handleSwitchMode('radial')}
            >
              Radial
            </button>
          </div>
        </div>

        <div className="ge-presets">
          {PRESET_DIRS.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => handlePresetClick(p)}
              className={`ge-preset-btn ${activePreset === p.id ? 'active' : ''}`}
              style={{ background: p.bg }}
            />
          ))}
        </div>

        <div
          ref={previewRef}
          className="ge-stage cp-checker"
          onPointerMove={handlePreviewPointerMove}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
        >
          <div style={{ position: 'absolute', inset: 0, background: computedGradient.css }} />

          <svg viewBox="0 0 100 100" width="100%" height="100%" style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}>
            <line
              x1={startPt.x}
              y1={startPt.y}
              x2={endPt.x}
              y2={endPt.y}
              stroke="rgba(255,255,255,0.85)"
              strokeWidth="0.9"
              strokeDasharray="2.5 2"
            />
          </svg>

          <div
            className="ge-handle"
            style={{ left: `${startPt.x}%`, top: `${startPt.y}%` }}
            onPointerDown={(e) => handlePreviewPointerDown(e, 'start')}
          >
            <div style={{ width: 7, height: 7, borderRadius: '50%', background: '#ffffff' }} />
          </div>

          <div
            className="ge-handle ge-handle-end"
            style={{ left: `${endPt.x}%`, top: `${endPt.y}%` }}
            onPointerDown={(e) => handlePreviewPointerDown(e, 'end')}
          >
            <div style={{ width: 7, height: 7, borderRadius: '50%', background: '#38bdf8' }} />
          </div>
        </div>

        <div className="ge-bar-wrap">
          <div
            ref={barRef}
            className="ge-bar cp-checker"
            onPointerMove={handleBarPointerMove}
            onPointerUp={endDrag}
            onPointerCancel={endDrag}
          >
            <div style={{ position: 'absolute', inset: 0, borderRadius: 999, background: rampCss }} />
            {stops.map((st) => {
              const isAct = st.id === activeStop?.id;
              return (
                <div
                  key={st.id}
                  className={`ge-stop-pin ${isAct ? 'active' : ''}`}
                  style={{ left: `${st.pos}%`, zIndex: isAct ? 5 : 2 }}
                  onPointerDown={(e) => handleBarPointerDown(e, st.id)}
                  onDoubleClick={() => setColorModalOpen(true)}
                >
                  <div className="ge-stop-swatch cp-checker">
                    <div style={{ width: '100%', height: '100%', background: st.color }} />
                  </div>
                  <div className="ge-stop-arrow" />
                </div>
              );
            })}
          </div>
        </div>

        <div className="ge-stop-ctrl">
          <button
            type="button"
            className="ge-swatch-btn cp-checker"
            onClick={() => setColorModalOpen(true)}
            title="Edit Stop Color"
          >
            <div style={{ width: '100%', height: '100%', background: activeStop?.color || '#ffffff' }} />
          </button>

          <div
            ref={alphaTrackRef}
            className="cp-track cp-checker"
            onPointerDown={(e) => {
              dragTargetRef.current = { kind: 'alpha' };
              e.currentTarget.setPointerCapture(e.pointerId);
              handleAlphaTrackMove(e.clientX);
            }}
            onPointerMove={(e) => {
              if (dragTargetRef.current?.kind === 'alpha') {
                handleAlphaTrackMove(e.clientX);
              }
            }}
            onPointerUp={endDrag}
          >
            <div
              className="cp-track-fill"
              style={{
                background: `linear-gradient(90deg, rgba(${activeParsed.r},${activeParsed.g},${activeParsed.b},0), rgb(${activeParsed.r},${activeParsed.g},${activeParsed.b}))`
              }}
            />
            <div
              className="cp-thumb"
              style={{
                left: `${activeParsed.a * 100}%`,
                background: activeStop?.color || '#ffffff'
              }}
            />
          </div>

          <span className="cp-slider-val" style={{ width: 28 }}>
            {Math.round(activeParsed.a * 100)}%
          </span>

          <button
            type="button"
            className="ge-fade-btn"
            onClick={handleFadeZero}
            title="Smooth Transparent Fade"
          >
            Fade 0%
          </button>
        </div>

        <div className="ge-dock">
          <button type="button" className="ge-dock-btn" onClick={handleAddStop} title="Add Stop">
            <Plus size={15} />
          </button>
          <button
            type="button"
            className="ge-dock-btn"
            disabled={stops.length <= 2}
            style={{ opacity: stops.length <= 2 ? 0.4 : 1 }}
            onClick={handleRemoveStop}
            title="Remove Stop"
          >
            <Minus size={15} />
          </button>
          <button type="button" className="ge-dock-btn" onClick={() => handleNudgeStop(-4)} title="Move Left">
            <ChevronLeft size={15} />
          </button>
          <button type="button" className="ge-dock-btn" onClick={handleReverseStops} title="Reverse">
            <ArrowLeftRight size={14} />
          </button>
          <button type="button" className="ge-dock-btn" onClick={() => handleNudgeStop(4)} title="Move Right">
            <ChevronRight size={15} />
          </button>
          <button
            type="button"
            className="ge-dock-btn accent"
            onClick={() => setColorModalOpen(true)}
            title="Color Picker"
          >
            <PaintBucket size={14} />
          </button>
        </div>

        <div className="cp-actions">
          <button type="button" className="btn-secondary" onClick={onCancel}>CANCEL</button>
          <button
            type="button"
            className="btn-primary"
            style={{ background: '#0284c7' }}
            onClick={() => onApply(computedGradient)}
          >
            OK
          </button>
        </div>
      </div>

      {colorModalOpen && activeStop && (
        <ColorPickerModal
          initialColor={activeStop.color || '#ffffff'}
          allowAlpha={true}
          showSaveBtn={true}
          onCancel={() => setColorModalOpen(false)}
          onApply={(nextColor) => {
            updateActiveStopColor(nextColor);
            setColorModalOpen(false);
          }}
        />
      )}
    </div>
  );
}
