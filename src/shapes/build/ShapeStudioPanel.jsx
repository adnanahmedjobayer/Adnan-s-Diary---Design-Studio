import React from 'react';
import {
  ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Check, Copy, Droplet,
  FlipHorizontal, FlipVertical, Grid, Hexagon, ImagePlus, Lock,
  MousePointer, Move, Navigation, Palette, PenTool, RefreshCw,
  RotateCw, Sparkles, Trash2, Unlock, Wand2
} from 'lucide-react';
import ColorPickerStrip from '../../color/ColorPickerStrip';
import { getObjectContours } from './shapeVectorEngine';
import { isObjectClosed } from './shapeBoolEngine';
import { SHAPE_CATALOG } from './useShapeStudio';

const SUBTOOL_TITLES = {
  shapes: 'Add Shape',
  svg: 'Import SVG',
  color: 'Color & Stroke',
  opacity: 'Opacity',
  transform: 'Size, Rotate & Nudge',
  pathops: 'Path Operations',
  symmetry: 'Mirror & Angle Repeat',
  align: 'Align & Distribute',
  export: 'Export & Save'
};

const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
const f = (n) => Number(n.toFixed(3));

function ShapeBuilderIcon({ size = 17 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
      <circle cx="9.5" cy="9.5" r="5.5" />
      <circle cx="14.5" cy="14.5" r="5.5" strokeDasharray="2.5 2" />
      <path d="M12 12l4 8 1.5-3 3-1.5-8.5-3.5z" fill="currentColor" stroke="none" />
    </svg>
  );
}

export default function ShapeStudioPanel({ studio }) {
  const {
    selectedIds, selectedObjs, selBounds, primaryObj,
    tool, setTool, subTool, setSubTool, setPenHover,
    activeColor, setActiveColor, activeStroke, setActiveStroke,
    shapeSides, setShapeSides, shapeInnerPct, setShapeInnerPct, shapeCornerR, setShapeCornerR, nodeRoundR, setNodeRoundR,
    shapeName, setShapeName, exportMode, setExportMode, svgDraft, setSvgDraft,
    lockRatio, setLockRatio, wDraft, setWDraft, hDraft, setHDraft, rotSliderDeg, setRotSliderDeg,
    symTab, setSymTab, mirrorAxis, setMirrorAxis, repeatCount, setRepeatCount,
    repeatStartDeg, setRepeatStartDeg, repeatSpreadDeg, setRepeatSpreadDeg, repeatAngles,
    setLiveXform, applyTransformMatrix, handleAddShape, handleDuplicateSelected, handleDeleteSelected,
    handleAlignCanvas, handleAlignSelection, handleDistributeSelection, nudgeSelected,
    applyExactDimensions, commitSliderRotation, handleOffsetSelected, handleRoundAllCorners,
    handleOutlineStroke, handleSimplifySelected, handleJoinEnds, handleSplitParts,
    handleMirrorCopyAxis, handleMirrorFlipAcross, handleMirrorWeld, handleApplyRepeat,
    handleSvgFile, handleImportSvgText, handleCopySvg, handleDownloadSvg, patchSelected
  } = studio;

  const hasSelection = selectedIds.length > 0;
  const curFill = primaryObj ? primaryObj.fill : activeColor;
  const isGrad = typeof curFill === 'string' && curFill.includes('gradient');
  const canSplitParts = selectedObjs.some((o) => getObjectContours(o).length > 1);
  const hasOpenSelected = selectedObjs.some((o) => !isObjectClosed(o));
  const angleSummary =
    repeatAngles.slice(0, 5).map((a) => `${a}°`).join(', ') +
    (repeatAngles.length > 5 ? ` … +${repeatAngles.length - 5}` : '');

  if (!subTool) {
    return (
      <div className="px-tool-scroll">
        <button type="button" className="px-tool-item" style={tool === 'select' ? { borderColor: '#fb7185', background: 'rgba(244,63,94,0.16)', color: '#fda4af' } : undefined} onClick={() => { setTool('select'); setPenHover(null); }}>
          <MousePointer size={17} /><span>Select</span>
        </button>
        <button type="button" className="px-tool-item" style={tool === 'node' ? { borderColor: '#38bdf8', background: 'rgba(56,189,248,0.16)', color: '#38bdf8' } : undefined} onClick={() => { setTool('node'); setPenHover(null); }}>
          <Navigation size={16} /><span>Node</span>
        </button>
        <button type="button" className="px-tool-item" style={tool === 'pen' ? { borderColor: '#38bdf8', background: 'rgba(56,189,248,0.16)', color: '#38bdf8' } : undefined} onClick={() => setTool('pen')}>
          <PenTool size={17} /><span>Pen</span>
        </button>
        <button type="button" className="px-tool-item" style={tool === 'shapebuilder' ? { borderColor: '#38bdf8', background: 'rgba(56,189,248,0.16)', color: '#38bdf8' } : undefined} onClick={() => { setTool('shapebuilder'); setPenHover(null); }}>
          <ShapeBuilderIcon size={17} /><span>Builder</span>
        </button>
        <button type="button" className="px-tool-item" style={tool === 'pan' ? { borderColor: '#38bdf8', background: 'rgba(56,189,248,0.16)', color: '#38bdf8' } : undefined} onClick={() => { setTool('pan'); setPenHover(null); }}>
          <Move size={16} /><span>Hand</span>
        </button>

        <button type="button" className="px-tool-item" onClick={() => setSubTool('shapes')}>
          <Hexagon size={17} /><span>+ Shape</span>
        </button>
        <button type="button" className="px-tool-item" onClick={() => setSubTool('svg')}>
          <ImagePlus size={17} /><span>+ SVG</span>
        </button>
        <button type="button" className="px-tool-item" onClick={() => setSubTool('color')}>
          <Palette size={17} /><span>Color</span>
        </button>
        <button type="button" className="px-tool-item" disabled={!hasSelection} style={!hasSelection ? { opacity: 0.35 } : undefined} onClick={() => setSubTool('opacity')}>
          <Droplet size={17} /><span>Opacity</span>
        </button>
        <button type="button" className="px-tool-item" disabled={!hasSelection} style={!hasSelection ? { opacity: 0.35 } : undefined} onClick={() => setSubTool('transform')}>
          <RotateCw size={17} /><span>Size/Rot</span>
        </button>
        <button type="button" className="px-tool-item" disabled={!hasSelection} style={!hasSelection ? { opacity: 0.35 } : undefined} onClick={() => setSubTool('pathops')}>
          <Wand2 size={17} /><span>Path Ops</span>
        </button>
        <button type="button" className="px-tool-item" disabled={!hasSelection} style={!hasSelection ? { opacity: 0.35 } : undefined} onClick={() => setSubTool('symmetry')}>
          <RefreshCw size={17} /><span>Mirror</span>
        </button>
        <button type="button" className="px-tool-item" disabled={!hasSelection} style={!hasSelection ? { opacity: 0.35 } : undefined} onClick={() => setSubTool('align')}>
          <Grid size={17} /><span>Align</span>
        </button>
        <button type="button" className="px-tool-item" disabled={!hasSelection} style={!hasSelection ? { opacity: 0.35 } : undefined} onClick={handleDuplicateSelected}>
          <Copy size={17} /><span>Copy</span>
        </button>
        <button type="button" className="px-tool-item" disabled={!selBounds} style={!selBounds ? { opacity: 0.35 } : undefined} onClick={() => selBounds && applyTransformMatrix(0, 0, -1, 1, 0, selBounds.cx, selBounds.cy)}>
          <FlipHorizontal size={17} /><span>Flip H</span>
        </button>
        <button type="button" className="px-tool-item" disabled={!selBounds} style={!selBounds ? { opacity: 0.35 } : undefined} onClick={() => selBounds && applyTransformMatrix(0, 0, 1, -1, 0, selBounds.cx, selBounds.cy)}>
          <FlipVertical size={17} /><span>Flip V</span>
        </button>
        <button type="button" className="px-tool-item" onClick={() => setSubTool('export')}>
          <Sparkles size={17} /><span>Export</span>
        </button>
        <button type="button" className="px-tool-item" disabled={!hasSelection} style={{ color: '#fda4af', opacity: hasSelection ? 1 : 0.35 }} onClick={handleDeleteSelected}>
          <Trash2 size={17} /><span>Delete</span>
        </button>
      </div>
    );
  }

  return (
    <>
      <div className="px-editor-head">
        <button type="button" className="px-back-btn" onClick={() => setSubTool(null)}>
          <ArrowLeft size={13} /> {SUBTOOL_TITLES[subTool]}
        </button>
        <button type="button" className="px-back-btn" style={{ background: '#0284c7' }} onClick={() => setSubTool(null)}>
          <Check size={13} /> Done
        </button>
      </div>

      <div className="px-editor-body" style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
        {subTool === 'shapes' && (
          <>
            <div className="vs-shape-grid">
              {SHAPE_CATALOG.map((sh) => (
                <button key={sh.id} type="button" className="vs-shape-cell" onClick={() => handleAddShape(sh.id)}>{sh.label}</button>
              ))}
            </div>
            <div className="slider-row" style={{ marginTop: 0 }}>
              <span style={{ minWidth: 64 }}>Sides: {shapeSides}</span>
              <input type="range" min="3" max="12" value={shapeSides} onChange={(e) => setShapeSides(Number(e.target.value))} />
            </div>
            <div className="slider-row" style={{ marginTop: 0 }}>
              <span style={{ minWidth: 64 }}>Inner: {shapeInnerPct}%</span>
              <input type="range" min="18" max="82" value={shapeInnerPct} onChange={(e) => setShapeInnerPct(Number(e.target.value))} />
            </div>
            <div className="slider-row" style={{ marginTop: 0 }}>
              <span style={{ minWidth: 64 }}>Corner: {shapeCornerR}</span>
              <input type="range" min="0" max="16" value={shapeCornerR} onChange={(e) => setShapeCornerR(Number(e.target.value))} />
            </div>
          </>
        )}

        {subTool === 'svg' && (
          <>
            <label className="vs-mini-btn active">
              <ImagePlus size={13} /> Pick .SVG File
              <input type="file" accept=".svg,image/svg+xml" hidden onChange={handleSvgFile} />
            </label>
            <textarea
              rows={2}
              className="modal-textarea"
              style={{ margin: 0, padding: '6px 8px', fontSize: 11 }}
              value={svgDraft}
              onChange={(e) => setSvgDraft(e.target.value)}
              placeholder="Or paste <svg>...</svg> or path d='M 10 10...'"
            />
            <button type="button" className="vs-mini-btn active" onClick={handleImportSvgText}>Import Path</button>
          </>
        )}

        {subTool === 'color' && (
          <>
            <div style={{ display: 'flex', gap: 5 }}>
              {[{ id: 'solid', l: 'Solid', op: 1 }, { id: 'glass', l: 'Glass', op: 0.25 }, { id: 'none', l: 'None', op: 0 }].map((m) => (
                <button key={m.id} type="button" className={`vs-mini-btn ${Math.abs((primaryObj?.fillOpacity ?? 0.88) - m.op) < 0.15 ? 'active' : ''}`} style={{ flex: 1 }} onClick={() => patchSelected({ fillOpacity: m.op })}>{m.l}</button>
              ))}
            </div>
            <span className="vs-sec-title">Fill Color</span>
            <ColorPickerStrip
              allowGradient={true}
              colorMode={isGrad ? 'gradient' : 'solid'}
              solidValue={!isGrad ? curFill : '#38bdf8'}
              gradientCss={isGrad ? curFill : ''}
              onSelectSolid={(hex) => { setActiveColor(hex); patchSelected({ fill: hex }); }}
              onSelectGradient={(g) => { setActiveColor(g.css); patchSelected({ fill: g.css }); }}
            />
            <div className="slider-row" style={{ marginTop: 0 }}>
              <span style={{ minWidth: 66 }}>Stroke: {primaryObj?.strokeWidth ?? 0.7}</span>
              <input type="range" min="0" max="8" step="0.5" value={primaryObj?.strokeWidth ?? 0.7} onChange={(e) => patchSelected({ strokeWidth: Number(e.target.value) })} />
              <button type="button" className={`vs-mini-btn ${primaryObj?.strokeDash ? 'active' : ''}`} onClick={() => patchSelected({ strokeDash: !primaryObj?.strokeDash })}>Dash</button>
            </div>
            <span className="vs-sec-title">Stroke Color</span>
            <ColorPickerStrip
              allowGradient={false}
              solidValue={primaryObj?.stroke || activeStroke}
              onSelectSolid={(hex) => { setActiveStroke(hex); patchSelected({ stroke: hex }); }}
            />
          </>
        )}

        {subTool === 'opacity' && (
          <>
            <div className="slider-row" style={{ marginTop: 0 }}>
              <span style={{ minWidth: 72 }}>Opacity: {Math.round((primaryObj?.fillOpacity ?? 0.88) * 100)}%</span>
              <input type="range" min="0" max="100" value={Math.round((primaryObj?.fillOpacity ?? 0.88) * 100)} onChange={(e) => patchSelected({ fillOpacity: Number(e.target.value) / 100 })} />
            </div>
            <div style={{ display: 'flex', gap: 5 }}>
              {[100, 75, 50, 25, 0].map((pct) => (
                <button key={pct} type="button" className={`vs-mini-btn ${Math.round((primaryObj?.fillOpacity ?? 0.88) * 100) === pct ? 'active' : ''}`} style={{ flex: 1 }} onClick={() => patchSelected({ fillOpacity: pct / 100 })}>{pct}%</button>
              ))}
            </div>
          </>
        )}

        {subTool === 'transform' && (
          <>
            <div className="vs-num-row">
              <div className="vs-num-box">
                <span>W</span>
                <input type="number" className="vs-num-input" value={wDraft} onChange={(e) => setWDraft(e.target.value)} onBlur={() => applyExactDimensions(wDraft, hDraft, 'w')} onKeyDown={(e) => e.key === 'Enter' && applyExactDimensions(wDraft, hDraft, 'w')} />
              </div>
              <button type="button" className={`vs-mini-btn ${lockRatio ? 'active' : ''}`} onClick={() => setLockRatio(!lockRatio)}>{lockRatio ? <Lock size={12} /> : <Unlock size={12} />}</button>
              <div className="vs-num-box">
                <span>H</span>
                <input type="number" className="vs-num-input" value={hDraft} onChange={(e) => setHDraft(e.target.value)} onBlur={() => applyExactDimensions(wDraft, hDraft, 'h')} onKeyDown={(e) => e.key === 'Enter' && applyExactDimensions(wDraft, hDraft, 'h')} />
              </div>
              <button type="button" className="vs-mini-btn active" onClick={() => applyExactDimensions(wDraft, hDraft, 'w')}>Set</button>
            </div>
            <div className="slider-row" style={{ marginTop: 0 }}>
              <span style={{ minWidth: 66 }}>Rotate: {rotSliderDeg}°</span>
              <input
                type="range" min="-180" max="180" value={rotSliderDeg}
                onChange={(e) => {
                  const deg = Number(e.target.value);
                  setRotSliderDeg(deg);
                  if (selBounds) setLiveXform({ dx: 0, dy: 0, sx: 1, sy: 1, rot: deg, ax: selBounds.cx, ay: selBounds.cy });
                }}
                onPointerUp={commitSliderRotation}
                onTouchEnd={commitSliderRotation}
              />
              <button type="button" className="vs-mini-btn" onClick={() => selBounds && applyTransformMatrix(0, 0, 1, 1, 45, selBounds.cx, selBounds.cy)}>+45°</button>
            </div>
            <div style={{ display: 'flex', gap: 5 }}>
              <button type="button" className="vs-mini-btn" style={{ flex: 1 }} onClick={() => nudgeSelected(-1, 0)}><ArrowLeft size={13} /></button>
              <button type="button" className="vs-mini-btn" style={{ flex: 1 }} onClick={() => nudgeSelected(0, -1)}><ArrowUp size={13} /></button>
              <button type="button" className="vs-mini-btn" style={{ flex: 1 }} onClick={() => nudgeSelected(0, 1)}><ArrowDown size={13} /></button>
              <button type="button" className="vs-mini-btn" style={{ flex: 1 }} onClick={() => nudgeSelected(1, 0)}><ArrowRight size={13} /></button>
            </div>
          </>
        )}

        {subTool === 'pathops' && (
          <>
            <span className="vs-sec-title">Offset Path (+Expand / -Inset)</span>
            <div style={{ display: 'flex', gap: 5 }}>
              <button type="button" className="vs-mini-btn" style={{ flex: 1 }} onClick={() => handleOffsetSelected(-2)}>-2</button>
              <button type="button" className="vs-mini-btn" style={{ flex: 1 }} onClick={() => handleOffsetSelected(-1)}>-1</button>
              <button type="button" className="vs-mini-btn" style={{ flex: 1 }} onClick={() => handleOffsetSelected(1)}>+1</button>
              <button type="button" className="vs-mini-btn" style={{ flex: 1 }} onClick={() => handleOffsetSelected(2)}>+2</button>
            </div>
            <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
              <button type="button" className="vs-mini-btn" style={{ flex: 1 }} onClick={handleRoundAllCorners}>Round All ({nodeRoundR})</button>
              <button type="button" className="vs-mini-btn" onClick={() => setNodeRoundR((r) => (r >= 10 ? 1.5 : Number((r + 2).toFixed(1))))}>±R</button>
              <button type="button" className="vs-mini-btn" style={{ flex: 1 }} onClick={handleOutlineStroke}>Outline Stroke</button>
            </div>
            <div style={{ display: 'flex', gap: 5 }}>
              <button type="button" className="vs-mini-btn" style={{ flex: 1 }} onClick={handleSimplifySelected}>Simplify</button>
              {hasOpenSelected && <button type="button" className="vs-mini-btn" style={{ flex: 1 }} onClick={handleJoinEnds}>Join Ends</button>}
              {canSplitParts && <button type="button" className="vs-mini-btn" style={{ flex: 1 }} onClick={handleSplitParts}>Split Contours</button>}
            </div>
          </>
        )}

        {subTool === 'symmetry' && (
          <>
            <div style={{ display: 'flex', gap: 5 }}>
              <button type="button" className={`vs-mini-btn ${symTab === 'mirror' ? 'active' : ''}`} style={{ flex: 1 }} onClick={() => setSymTab('mirror')}>Mirror Line</button>
              <button type="button" className={`vs-mini-btn ${symTab === 'repeat' ? 'active' : ''}`} style={{ flex: 1 }} onClick={() => setSymTab('repeat')}>Repeat (1–20)</button>
            </div>

            {symTab === 'mirror' ? (
              <>
                <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                  <button type="button" className="vs-mini-btn" style={{ flex: 1 }} onClick={() => setMirrorAxis({ px: 50, py: 50, deg: 0 })}>Center |</button>
                  <button type="button" className="vs-mini-btn" style={{ flex: 1 }} onClick={() => setMirrorAxis({ px: 50, py: 50, deg: 90 })}>Center —</button>
                  <button type="button" className="vs-mini-btn" style={{ flex: 1 }} disabled={!selBounds} onClick={() => selBounds && setMirrorAxis({ px: f(selBounds.maxX), py: f(selBounds.cy), deg: 0 })}>Edge R</button>
                  <button type="button" className="vs-mini-btn" style={{ flex: 1 }} disabled={!selBounds} onClick={() => selBounds && setMirrorAxis({ px: f(selBounds.cx), py: f(selBounds.maxY), deg: 90 })}>Edge B</button>
                  <button type="button" className="vs-mini-btn" onClick={() => setMirrorAxis((m) => ({ ...m, deg: -45 }))}>45°</button>
                </div>
                <div className="slider-row" style={{ marginTop: 0 }}>
                  <span style={{ minWidth: 64 }}>Angle: {Math.round(mirrorAxis.deg)}°</span>
                  <input type="range" min="-90" max="90" value={clamp(mirrorAxis.deg, -90, 90)} onChange={(e) => setMirrorAxis((m) => ({ ...m, deg: Number(e.target.value) }))} />
                </div>
                <div style={{ display: 'flex', gap: 5 }}>
                  <button type="button" className="vs-mini-btn active" style={{ flex: 1 }} onClick={handleMirrorCopyAxis}>Mirror Copy</button>
                  <button type="button" className="vs-mini-btn" style={{ flex: 1 }} onClick={handleMirrorFlipAcross}>Flip Across</button>
                  <button type="button" className="vs-mini-btn active" style={{ flex: 1, background: '#0369a1' }} onClick={handleMirrorWeld}>Mirror & Weld</button>
                </div>
              </>
            ) : (
              <>
                <div className="slider-row" style={{ marginTop: 0 }}>
                  <span style={{ minWidth: 72 }}>Copies: {repeatCount}</span>
                  <input type="range" min="1" max="20" step="1" value={repeatCount} onChange={(e) => setRepeatCount(Number(e.target.value))} />
                </div>
                <div className="slider-row" style={{ marginTop: 0 }}>
                  <span style={{ minWidth: 72 }}>Start: {repeatStartDeg}°</span>
                  <input type="range" min="-180" max="180" step="5" value={repeatStartDeg} onChange={(e) => setRepeatStartDeg(Number(e.target.value))} />
                  <button type="button" className="vs-mini-btn" onClick={() => setRepeatStartDeg(0)}>0°</button>
                </div>
                <div className="slider-row" style={{ marginTop: 0 }}>
                  <span style={{ minWidth: 72 }}>Spread: {repeatSpreadDeg}°</span>
                  <input type="range" min="15" max="360" step="5" value={repeatSpreadDeg} onChange={(e) => setRepeatSpreadDeg(Number(e.target.value))} />
                  <button type="button" className="vs-mini-btn" onClick={() => setRepeatSpreadDeg(360)}>360°</button>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 10, color: '#94a3b8' }}>
                  <span>Angles: {angleSummary}</span>
                  <button type="button" className="vs-mini-btn" style={{ padding: '2px 7px', fontSize: 10 }} onClick={() => setMirrorAxis((m) => ({ ...m, px: 50, py: 50 }))}>Center Pivot</button>
                </div>
                <div style={{ display: 'flex', gap: 5 }}>
                  <button type="button" className="vs-mini-btn active" style={{ flex: 1 }} onClick={() => handleApplyRepeat(false)}>Apply ×{repeatCount}</button>
                  <button type="button" className="vs-mini-btn active" style={{ flex: 1, background: '#0369a1' }} onClick={() => handleApplyRepeat(true)}>Apply & Weld</button>
                </div>
              </>
            )}
          </>
        )}

        {subTool === 'align' && (
          <>
            <span className="vs-sec-title">Align to Canvas</span>
            <div className="vs-align-grid">
              <button type="button" className="vs-mini-btn" disabled={!selBounds} onClick={() => handleAlignCanvas('x', 'start')}>Left</button>
              <button type="button" className="vs-mini-btn" disabled={!selBounds} onClick={() => handleAlignCanvas('x', 'center')}>Center X</button>
              <button type="button" className="vs-mini-btn" disabled={!selBounds} onClick={() => handleAlignCanvas('x', 'end')}>Right</button>
              <button type="button" className="vs-mini-btn" disabled={!selBounds} onClick={() => handleAlignCanvas('y', 'start')}>Top</button>
              <button type="button" className="vs-mini-btn" disabled={!selBounds} onClick={() => handleAlignCanvas('y', 'center')}>Center Y</button>
              <button type="button" className="vs-mini-btn" disabled={!selBounds} onClick={() => handleAlignCanvas('y', 'end')}>Bottom</button>
            </div>
            {selectedIds.length >= 2 && (
              <>
                <span className="vs-sec-title" style={{ color: '#7dd3fc' }}>Align Selection</span>
                <div className="vs-align-grid">
                  <button type="button" className="vs-mini-btn" onClick={() => handleAlignSelection('x', 'start')}>Left</button>
                  <button type="button" className="vs-mini-btn" onClick={() => handleAlignSelection('x', 'center')}>Center X</button>
                  <button type="button" className="vs-mini-btn" onClick={() => handleAlignSelection('x', 'end')}>Right</button>
                  <button type="button" className="vs-mini-btn" onClick={() => handleAlignSelection('y', 'start')}>Top</button>
                  <button type="button" className="vs-mini-btn" onClick={() => handleAlignSelection('y', 'center')}>Center Y</button>
                  <button type="button" className="vs-mini-btn" onClick={() => handleAlignSelection('y', 'end')}>Bottom</button>
                </div>
              </>
            )}
            {selectedIds.length >= 3 && (
              <div style={{ display: 'flex', gap: 5 }}>
                <button type="button" className="vs-mini-btn" style={{ flex: 1 }} onClick={() => handleDistributeSelection('x')}>Distribute H</button>
                <button type="button" className="vs-mini-btn" style={{ flex: 1 }} onClick={() => handleDistributeSelection('y')}>Distribute V</button>
              </div>
            )}
          </>
        )}

        {subTool === 'export' && (
          <>
            <input
              type="text"
              className="modal-textarea"
              style={{ margin: 0, padding: '6px 8px', fontSize: 11 }}
              value={shapeName}
              onChange={(e) => setShapeName(e.target.value)}
              placeholder="Shape name (optional)..."
            />
            <div style={{ display: 'flex', gap: 5 }}>
              <button type="button" className={`vs-mini-btn ${exportMode === 'compound' ? 'active' : ''}`} style={{ flex: 1 }} onClick={() => setExportMode('compound')}>Single Color</button>
              <button type="button" className={`vs-mini-btn ${exportMode === 'multicolor' ? 'active' : ''}`} style={{ flex: 1 }} onClick={() => setExportMode('multicolor')}>Multi-Color</button>
            </div>
            <div style={{ display: 'flex', gap: 5 }}>
              <button type="button" className="vs-mini-btn" style={{ flex: 1 }} onClick={handleCopySvg}>Copy SVG</button>
              <button type="button" className="vs-mini-btn" style={{ flex: 1 }} onClick={handleDownloadSvg}>Download .SVG</button>
            </div>
          </>
        )}
      </div>
    </>
  );
}
