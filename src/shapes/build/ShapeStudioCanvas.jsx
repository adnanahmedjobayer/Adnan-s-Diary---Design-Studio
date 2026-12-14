import React, { useId } from 'react';
import {
  ArrowDown, ArrowUp, CheckSquare, Eye, EyeOff, Lock, Minus, Plus, Unlock, X
} from 'lucide-react';
import { parseGradientCss, splitSvgStopColor } from '../../color/colorPalette';
import {
  evalCubicMidpoint,
  getObjectContours,
  getObjectPathD,
  isZeroHandle
} from './shapeVectorEngine';
import { isObjectClosed } from './shapeBoolEngine';

const f = (n) => Number(n.toFixed(3));

function renderGradientDef(id, colorStr) {
  const parsed =
    typeof colorStr === 'string' && (colorStr.includes('linear-gradient') || colorStr.includes('radial-gradient'))
      ? parseGradientCss(colorStr)
      : null;
  if (!parsed) return null;
  if (parsed.type === 'radial') {
    return (
      <radialGradient key={id} id={id} gradientUnits="objectBoundingBox" cx={(parsed.cx ?? 50) / 100} cy={(parsed.cy ?? 50) / 100} r={0.65}>
        {parsed.stops.map((st, idx) => {
          const s = splitSvgStopColor(st.color);
          return <stop key={idx} offset={`${Math.max(0, Math.min(100, st.pos))}%`} stopColor={s.color} stopOpacity={s.opacity} />;
        })}
      </radialGradient>
    );
  }
  const rad = (((parsed.angle ?? 135) - 90) * Math.PI) / 180;
  const dx = Math.cos(rad) * 0.5, dy = Math.sin(rad) * 0.5;
  return (
    <linearGradient key={id} id={id} gradientUnits="objectBoundingBox" x1={f(0.5 - dx)} y1={f(0.5 - dy)} x2={f(0.5 + dx)} y2={f(0.5 + dy)}>
      {parsed.stops.map((st, idx) => {
        const s = splitSvgStopColor(st.color);
        return <stop key={idx} offset={`${Math.max(0, Math.min(100, st.pos))}%`} stopColor={s.color} stopOpacity={s.opacity} />;
      })}
    </linearGradient>
  );
}

export function ShapeStudioSvgLayer({ studio }) {
  const studioUid = useId().replace(/:/g, '');
  const {
    svgRef, u, objects, selSet, selectedObjs, selBounds, primaryContours,
    tool, subTool, symTab, mirrorAxis, repeatAngles, sbMode, sbPreviewD, wireframe,
    activeNode, penHover, isPenOpen, liveXform, snapGuides,
    handleCanvasDown, handleCanvasMove, handleCanvasUp
  } = studio;

  const xformAttr = liveXform
    ? `translate(${liveXform.dx}, ${liveXform.dy}) translate(${liveXform.ax}, ${liveXform.ay}) rotate(${liveXform.rot}) scale(${liveXform.sx}, ${liveXform.sy}) translate(${-liveXform.ax}, ${-liveXform.ay})`
    : undefined;

  const mirrorReflectAttr = `translate(${mirrorAxis.px}, ${mirrorAxis.py}) rotate(${-mirrorAxis.deg}) scale(-1, 1) rotate(${mirrorAxis.deg}) translate(${-mirrorAxis.px}, ${-mirrorAxis.py})`;
  const mirrorRad = (mirrorAxis.deg * Math.PI) / 180;
  const mUx = Math.sin(mirrorRad), mUy = Math.cos(mirrorRad), mArm = 22 * u;

  const activePenContour = tool === 'pen' && isPenOpen ? primaryContours[primaryContours.length - 1] : null;
  const activePenLastNode = activePenContour ? activePenContour.nodes[activePenContour.nodes.length - 1] : null;
  const activePenFirstNode = activePenContour && activePenContour.nodes.length >= 3 ? activePenContour.nodes[0] : null;

  return (
    <svg
      ref={svgRef}
      viewBox="0 0 100 100"
      preserveAspectRatio="xMidYMid meet"
      className="vs-inline-svg"
      onClick={(e) => e.stopPropagation()}
      onPointerDown={handleCanvasDown}
      onPointerMove={handleCanvasMove}
      onPointerUp={handleCanvasUp}
      onPointerCancel={handleCanvasUp}
    >
      <defs>
        {objects.map((o) => renderGradientDef(`${studioUid}_fg_${o.id}`, o.fill))}
      </defs>

      {wireframe && (
        <rect x="0" y="0" width="100" height="100" fill="none" stroke="rgba(56,189,248,0.28)" strokeWidth={0.5 * u} strokeDasharray={`${2 * u} ${2 * u}`} />
      )}

      {objects.map((obj) => {
        if (obj.visible === false) return null;
        const d = getObjectPathD(obj);
        if (!d) return null;
        const isSel = selSet.has(obj.id);
        const isWire = wireframe || tool === 'shapebuilder';
        const hasGrad = typeof obj.fill === 'string' && obj.fill.includes('gradient');
        const fillVal = isWire ? 'none' : (obj.fillOpacity ?? 1) <= 0 ? 'none' : hasGrad ? `url(#${studioUid}_fg_${obj.id})` : obj.fill;
        const hasOpen = getObjectContours(obj).some((c) => c.closed === false);
        const strokeVal = isWire ? (isSel ? '#38bdf8' : '#e2e8f0') : ((obj.strokeWidth || 0) > 0 || hasOpen) ? (obj.stroke || '#ffffff') : 'none';
        const strokeW = isWire ? 0.65 * u : (obj.strokeWidth || 0) > 0 ? obj.strokeWidth : hasOpen ? 1.8 : 0;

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

      {subTool === 'symmetry' && symTab === 'mirror' && selectedObjs.length > 0 && (
        <g style={{ pointerEvents: 'none' }}>
          <g transform={mirrorReflectAttr}>
            <g transform={xformAttr || undefined}>
              {selectedObjs.map((obj) => {
                const d = getObjectPathD(obj);
                if (!d) return null;
                return (
                  <path
                    key={`mprev_${obj.id}`}
                    d={d}
                    fill="rgba(56, 189, 248, 0.28)"
                    fillRule={obj.fillRule || 'evenodd'}
                    stroke="#38bdf8"
                    strokeWidth={0.85 * u}
                    strokeDasharray={`${2.2 * u} ${1.4 * u}`}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                );
              })}
            </g>
          </g>
          <line x1={mirrorAxis.px - mUx * 160} y1={mirrorAxis.py - mUy * 160} x2={mirrorAxis.px + mUx * 160} y2={mirrorAxis.py + mUy * 160} stroke="#f43f5e" strokeWidth={0.85 * u} strokeDasharray={`${3 * u} ${2 * u}`} />
          <line x1={mirrorAxis.px - mUx * mArm} y1={mirrorAxis.py - mUy * mArm} x2={mirrorAxis.px + mUx * mArm} y2={mirrorAxis.py + mUy * mArm} stroke="#fb7185" strokeWidth={1.3 * u} />
          <circle cx={mirrorAxis.px + mUx * mArm} cy={mirrorAxis.py + mUy * mArm} r={2.3 * u} fill="#fbbf24" stroke="#0f172a" strokeWidth={0.6 * u} />
          <circle cx={mirrorAxis.px - mUx * mArm} cy={mirrorAxis.py - mUy * mArm} r={2.3 * u} fill="#fbbf24" stroke="#0f172a" strokeWidth={0.6 * u} />
          <circle cx={mirrorAxis.px} cy={mirrorAxis.py} r={3.1 * u} fill="#f43f5e" stroke="#ffffff" strokeWidth={0.7 * u} />
        </g>
      )}

      {subTool === 'symmetry' && symTab === 'repeat' && selectedObjs.length > 0 && (
        <g style={{ pointerEvents: 'none' }}>
          {repeatAngles.map((deg, idx) => (
            <g key={`rprev_${idx}_${deg}`} transform={`rotate(${deg}, ${mirrorAxis.px}, ${mirrorAxis.py})`}>
              <g transform={xformAttr || undefined}>
                {selectedObjs.map((obj) => {
                  const d = getObjectPathD(obj);
                  if (!d) return null;
                  return (
                    <path
                      key={`rp_${obj.id}`}
                      d={d}
                      fill="rgba(56, 189, 248, 0.24)"
                      fillRule={obj.fillRule || 'evenodd'}
                      stroke="#38bdf8"
                      strokeWidth={0.75 * u}
                      strokeDasharray={`${2 * u} ${1.3 * u}`}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  );
                })}
              </g>
            </g>
          ))}
          <circle cx={mirrorAxis.px} cy={mirrorAxis.py} r={5.5 * u} fill="none" stroke="rgba(244,63,94,0.45)" strokeWidth={0.6 * u} strokeDasharray={`${1.5 * u} ${1.2 * u}`} />
          <circle cx={mirrorAxis.px} cy={mirrorAxis.py} r={3.1 * u} fill="#f43f5e" stroke="#ffffff" strokeWidth={0.7 * u} />
        </g>
      )}

      {activePenLastNode && penHover && (
        <g style={{ pointerEvents: 'none' }}>
          <path
            d={
              isZeroHandle(activePenLastNode.outX, activePenLastNode.outY)
                ? `M ${activePenLastNode.x} ${activePenLastNode.y} L ${penHover.x} ${penHover.y}`
                : `M ${activePenLastNode.x} ${activePenLastNode.y} C ${activePenLastNode.x + activePenLastNode.outX} ${activePenLastNode.y + activePenLastNode.outY}, ${penHover.x} ${penHover.y}, ${penHover.x} ${penHover.y}`
            }
            fill="none"
            stroke={penHover.closingSnap ? '#4ade80' : '#38bdf8'}
            strokeWidth={0.7 * u}
            strokeDasharray={`${2 * u} ${1.5 * u}`}
          />
          {penHover.closingSnap && activePenFirstNode && (
            <circle cx={activePenFirstNode.x} cy={activePenFirstNode.y} r={4.2 * u} fill="none" stroke="#4ade80" strokeWidth={0.75 * u} />
          )}
        </g>
      )}

      {sbPreviewD && (
        <path
          d={sbPreviewD}
          fill={sbMode === 'merge' ? 'rgba(56, 189, 248, 0.45)' : 'rgba(244, 63, 94, 0.45)'}
          fillRule="evenodd"
          stroke={sbMode === 'merge' ? '#38bdf8' : '#f43f5e'}
          strokeWidth={0.95 * u}
        />
      )}

      {snapGuides.v.map((g, i) => (
        <line key={`gv_${i}`} x1={g.pos} y1="-50" x2={g.pos} y2="150" stroke={g.kind === 'center' ? '#f43f5e' : '#38bdf8'} strokeWidth={0.55 * u} strokeDasharray={`${2 * u} ${1.5 * u}`} />
      ))}
      {snapGuides.h.map((g, i) => (
        <line key={`gh_${i}`} x1="-50" y1={g.pos} x2="150" y2={g.pos} stroke={g.kind === 'center' ? '#f43f5e' : '#38bdf8'} strokeWidth={0.55 * u} strokeDasharray={`${2 * u} ${1.5 * u}`} />
      ))}

      {tool === 'select' && selBounds && !liveXform && (
        <g style={{ pointerEvents: 'none' }}>
          <rect x={selBounds.minX} y={selBounds.minY} width={selBounds.width} height={selBounds.height} fill="none" stroke="#38bdf8" strokeWidth={0.65 * u} strokeDasharray={`${2 * u} ${1.5 * u}`} />
          <line x1={selBounds.cx} y1={selBounds.minY} x2={selBounds.cx} y2={selBounds.minY - 8 * u} stroke="#38bdf8" strokeWidth={0.65 * u} />
          <circle cx={selBounds.cx} cy={selBounds.minY - 8 * u} r={2.3 * u} fill="#fbbf24" stroke="#0f172a" strokeWidth={0.55 * u} />
          <rect x={selBounds.maxX - 1.3 * u} y={selBounds.cy - 2.3 * u} width={2.6 * u} height={4.6 * u} rx={0.9 * u} fill="#e2e8f0" stroke="#0f172a" strokeWidth={0.5 * u} />
          <rect x={selBounds.minX - 1.3 * u} y={selBounds.cy - 2.3 * u} width={2.6 * u} height={4.6 * u} rx={0.9 * u} fill="#e2e8f0" stroke="#0f172a" strokeWidth={0.5 * u} />
          <rect x={selBounds.cx - 2.3 * u} y={selBounds.maxY - 1.3 * u} width={4.6 * u} height={2.6 * u} rx={0.9 * u} fill="#e2e8f0" stroke="#0f172a" strokeWidth={0.5 * u} />
          <rect x={selBounds.cx - 2.3 * u} y={selBounds.minY - 1.3 * u} width={4.6 * u} height={2.6 * u} rx={0.9 * u} fill="#e2e8f0" stroke="#0f172a" strokeWidth={0.5 * u} />
          <circle cx={selBounds.minX} cy={selBounds.minY} r={2.3 * u} fill="#38bdf8" stroke="#ffffff" strokeWidth={0.6 * u} />
          <circle cx={selBounds.maxX} cy={selBounds.minY} r={2.3 * u} fill="#38bdf8" stroke="#ffffff" strokeWidth={0.6 * u} />
          <circle cx={selBounds.minX} cy={selBounds.maxY} r={2.3 * u} fill="#38bdf8" stroke="#ffffff" strokeWidth={0.6 * u} />
          <circle cx={selBounds.maxX} cy={selBounds.maxY} r={2.3 * u} fill="#38bdf8" stroke="#ffffff" strokeWidth={0.6 * u} />
        </g>
      )}

      {(tool === 'node' || tool === 'pen') && primaryContours.length > 0 && (
        <g style={{ pointerEvents: 'none' }}>
          {primaryContours.map((contour, cIdx) => {
            const nodes = contour.nodes || [];
            return (
              <g key={`cnt_${cIdx}`}>
                {tool === 'node' &&
                  nodes.map((p1, i) => {
                    if (contour.closed === false && i === nodes.length - 1) return null;
                    const mid = evalCubicMidpoint(p1, nodes[(i + 1) % nodes.length]);
                    return (
                      <g key={`mid_${cIdx}_${i}`}>
                        <circle cx={mid.x} cy={mid.y} r={1.8 * u} fill="#0f172a" stroke="#38bdf8" strokeWidth={0.55 * u} />
                        <line x1={mid.x - 0.8 * u} y1={mid.y} x2={mid.x + 0.8 * u} y2={mid.y} stroke="#38bdf8" strokeWidth={0.55 * u} />
                        <line x1={mid.x} y1={mid.y - 0.8 * u} x2={mid.x} y2={mid.y + 0.8 * u} stroke="#38bdf8" strokeWidth={0.55 * u} />
                      </g>
                    );
                  })}
                {nodes.map((nd, nIdx) => {
                  const isAct = activeNode?.cIdx === cIdx && activeNode?.nIdx === nIdx;
                  return (
                    <g key={`nd_${cIdx}_${nIdx}`}>
                      {isAct && !isZeroHandle(nd.inX, nd.inY) && (
                        <>
                          <line x1={nd.x} y1={nd.y} x2={nd.x + nd.inX} y2={nd.y + nd.inY} stroke="#fbbf24" strokeWidth={0.65 * u} />
                          <circle cx={nd.x + nd.inX} cy={nd.y + nd.inY} r={1.9 * u} fill="#fbbf24" />
                        </>
                      )}
                      {isAct && !isZeroHandle(nd.outX, nd.outY) && (
                        <>
                          <line x1={nd.x} y1={nd.y} x2={nd.x + nd.outX} y2={nd.y + nd.outY} stroke="#fbbf24" strokeWidth={0.65 * u} />
                          <circle cx={nd.x + nd.outX} cy={nd.y + nd.outY} r={1.9 * u} fill="#fbbf24" />
                        </>
                      )}
                      <circle cx={nd.x} cy={nd.y} r={(isAct ? 2.8 : 2.1) * u} fill={isAct ? '#38bdf8' : nIdx === 0 && contour.closed === false ? '#4ade80' : '#ffffff'} stroke="#0f172a" strokeWidth={0.65 * u} />
                    </g>
                  );
                })}
              </g>
            );
          })}
        </g>
      )}
    </svg>
  );
}

export function ShapeStudioOverlayUI({ studio }) {
  const {
    objects, selSet, selectedObjs, selectedIds, setSelectedIds, multiSelect, setMultiSelect,
    selBounds, tool, setTool, subTool, symTab, mirrorAxis, repeatCount, repeatStartDeg, repeatSpreadDeg,
    sbMode, setSbMode, wireframe, setWireframe, layersOpen, setLayersOpen,
    activeNodeObj, isPenOpen, liveXform, nodeRoundR, setNodeRoundR,
    moveObjectOrder, commitObjects, handleRunBool, handleCompoundCombine,
    patchActiveNodeAction, handleJoinEnds, handleUndoPenPoint, handleClosePenContour, handleFinishPenOpen
  } = studio;

  const hasOpenSelected = selectedObjs.some((o) => !isObjectClosed(o));
  const showCtx = !subTool && (tool === 'shapebuilder' || (tool === 'pen' && isPenOpen) || (tool === 'node' && activeNodeObj) || (tool === 'select' && selectedIds.length >= 2));

  const hudText =
    subTool === 'symmetry'
      ? symTab === 'mirror'
        ? `Mirror ${Math.round(mirrorAxis.deg)}°`
        : `Repeat ×${repeatCount} (${repeatStartDeg}°/${repeatSpreadDeg}°)`
      : tool === 'shapebuilder'
      ? `Builder (${sbMode === 'merge' ? '+ Merge' : '- Erase'})`
      : liveXform && liveXform.rot !== 0
      ? `${Math.round(liveXform.rot)}°`
      : liveXform && (liveXform.sx !== 1 || liveXform.sy !== 1) && selBounds
      ? `W ${Math.round(selBounds.width * liveXform.sx)} × H ${Math.round(selBounds.height * liveXform.sy)}`
      : selBounds
      ? `W ${Math.round(selBounds.width)} × H ${Math.round(selBounds.height)}`
      : null;

  return (
    <>
      {hudText && (
        <div className="smart-hud-wrap" style={{ top: 8 }}>
          <div className="smart-hud-pill is-snapped">{hudText}</div>
        </div>
      )}

      <div className="vs-wire-pill" onPointerDown={(e) => e.stopPropagation()} onClick={(e) => e.stopPropagation()}>
        <button
          type="button"
          className={`vs-mini-btn ${wireframe ? 'active' : ''}`}
          style={{ padding: '4px 7px', borderRadius: 999 }}
          onClick={() => setWireframe(!wireframe)}
          title="Wireframe"
        >
          <Eye size={13} />
        </button>
      </div>

      {showCtx && (
        <div className="vs-inline-ctx" onPointerDown={(e) => e.stopPropagation()} onClick={(e) => e.stopPropagation()}>
          {tool === 'shapebuilder' && (
            <>
              <button type="button" className={`vs-mini-btn ${sbMode === 'merge' ? 'active' : ''}`} onClick={() => setSbMode('merge')}><Plus size={12} /> Merge</button>
              <button type="button" className={`vs-mini-btn erase ${sbMode === 'erase' ? 'active' : ''}`} onClick={() => setSbMode('erase')}><Minus size={12} /> Erase</button>
              <button type="button" className="vs-mini-btn" onClick={() => setTool('select')}>Done</button>
            </>
          )}
          {tool === 'pen' && isPenOpen && (
            <>
              <button type="button" className="vs-mini-btn" onClick={handleUndoPenPoint}>Undo Pt</button>
              <button type="button" className="vs-mini-btn active" onClick={handleClosePenContour}>Close</button>
              <button type="button" className="vs-mini-btn" onClick={handleFinishPenOpen}>Finish Open</button>
            </>
          )}
          {tool === 'node' && activeNodeObj && (
            <>
              <button type="button" className={`vs-mini-btn ${activeNodeObj.mode === 'smooth' ? 'active' : ''}`} onClick={() => patchActiveNodeAction('smooth')}>Smooth</button>
              <button type="button" className={`vs-mini-btn ${activeNodeObj.mode === 'broken' ? 'active' : ''}`} onClick={() => patchActiveNodeAction('broken')}>Break</button>
              <button type="button" className={`vs-mini-btn ${activeNodeObj.mode === 'corner' ? 'active' : ''}`} onClick={() => patchActiveNodeAction('sharp')}>Sharp</button>
              <button type="button" className="vs-mini-btn" onClick={() => patchActiveNodeAction('round')}>R({nodeRoundR})</button>
              <button type="button" className="vs-mini-btn" onClick={() => setNodeRoundR((r) => (r >= 10 ? 1.5 : Number((r + 2).toFixed(1))))}>±R</button>
              {hasOpenSelected && <button type="button" className="vs-mini-btn" onClick={handleJoinEnds}>Join</button>}
              <button type="button" className="vs-mini-btn danger" onClick={() => patchActiveNodeAction('delete')}>Del</button>
            </>
          )}
          {tool === 'select' && selectedIds.length >= 2 && (
            <>
              <button type="button" className="vs-mini-btn active" onClick={() => handleRunBool('union')}>Union</button>
              <button type="button" className="vs-mini-btn" onClick={() => handleRunBool('subtract')}>Cut</button>
              <button type="button" className="vs-mini-btn" onClick={() => handleRunBool('intersect')}>Intersect</button>
              <button type="button" className="vs-mini-btn" onClick={() => handleRunBool('exclude')}>Exclude</button>
              <button type="button" className="vs-mini-btn" onClick={handleCompoundCombine}>Compound</button>
            </>
          )}
        </div>
      )}

      {layersOpen && (
        <div className="vs-layers-sheet" onPointerDown={(e) => e.stopPropagation()} onClick={(e) => e.stopPropagation()}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: 11.5, fontWeight: 800 }}>Vector Layers ({objects.length})</span>
            <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
              <button type="button" className={`vs-mini-btn ${multiSelect ? 'active' : ''}`} style={{ padding: '3px 7px', fontSize: 10 }} onClick={() => setMultiSelect(!multiSelect)}>
                <CheckSquare size={11} /> Multi
              </button>
              <button type="button" className="layer-close-btn" style={{ width: 22, height: 22 }} onClick={() => setLayersOpen(false)}><X size={12} /></button>
            </div>
          </div>
          <div className="vs-layers-list">
            {[...objects].reverse().map((obj) => (
              <div
                key={obj.id}
                className={`vs-layer-row ${selSet.has(obj.id) ? 'selected' : ''}`}
                onClick={() => setSelectedIds((prev) => multiSelect ? (prev.includes(obj.id) ? prev.filter((id) => id !== obj.id) : [...prev, obj.id]) : [obj.id])}
              >
                <span className="vs-layer-dot" style={{ background: obj.fill }} />
                <span className="vs-layer-name">{obj.name || 'Shape'}</span>
                <button type="button" className="icon-btn" style={{ width: 22, height: 22 }} onClick={(e) => { e.stopPropagation(); moveObjectOrder(obj.id, 'up'); }}><ArrowUp size={11} /></button>
                <button type="button" className="icon-btn" style={{ width: 22, height: 22 }} onClick={(e) => { e.stopPropagation(); moveObjectOrder(obj.id, 'down'); }}><ArrowDown size={11} /></button>
                <button type="button" className="icon-btn" style={{ width: 22, height: 22 }} onClick={(e) => { e.stopPropagation(); commitObjects(objects.map((o) => (o.id === obj.id ? { ...o, visible: o.visible === false } : o))); }}>
                  {obj.visible === false ? <EyeOff size={11} /> : <Eye size={11} />}
                </button>
                <button type="button" className="icon-btn" style={{ width: 22, height: 22 }} onClick={(e) => { e.stopPropagation(); commitObjects(objects.map((o) => (o.id === obj.id ? { ...o, locked: !o.locked } : o))); }}>
                  {obj.locked ? <Lock size={11} /> : <Unlock size={11} />}
                </button>
              </div>
            ))}
          </div>
        </div>
      )}
    </>
  );
}
