import React, { useEffect, useRef, useState } from 'react';
import {
  GripVertical, Lock, Unlock, SquarePen,
  Eye, EyeOff, Trash2, X, Layers,
  CheckSquare, Square, ArrowUp, ArrowDown, Check, Copy, Move
} from 'lucide-react';
import { renderShapeSVG } from '../shapes/shapeSvgRenderer';

const MergeLayersIcon = ({ size = 16 }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <rect x="3" y="3" width="10" height="10" rx="2" />
    <rect x="11" y="11" width="10" height="10" rx="2" />
    <path d="M16 5l3 3-3 3" />
    <path d="M19 8h-3" />
    <path d="M8 19l-3-3 3-3" />
    <path d="M5 16h3" />
  </svg>
);

export default function LayerDrawer({
  open,
  onClose,
  layers,
  selectedId,
  onSelectLayer,
  onUpdateLayer,
  onEditText,
  onDuplicateLayer,
  onDeleteLayer,
  onReorderLayers,
  onMergeLayers,
  onStartGroupMove,
  onMultiDelete,
  onMultiLock,
  onMultiToggleVisible
}) {
  const [multiMode, setMultiMode] = useState(false);
  const [multiIds, setMultiIds] = useState([]);
  const [merging, setMerging] = useState(false);
  const [renamingId, setRenamingId] = useState(null);
  const [renameText, setRenameText] = useState('');
  const [dragState, setDragState] = useState(null);
  const dragRef = useRef(null);

  useEffect(() => {
    if (!open) {
      setMultiMode(false);
      setMultiIds([]);
      setMerging(false);
      setRenamingId(null);
      setDragState(null);
      dragRef.current = null;
    }
  }, [open]);

  if (!open) return null;

  const displayLayers = [...layers].reverse();
  const validMultiIds = multiIds.filter((id) => layers.some((l) => l.id === id));
  const selectedTargets = layers.filter((l) => validMultiIds.includes(l.id));
  const allLocked = selectedTargets.length > 0 && selectedTargets.every((l) => l.locked);
  const allHidden = selectedTargets.length > 0 && selectedTargets.every((l) => l.visible === false);

  const toggleMultiId = (id) => {
    setMultiIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const toggleSelectAll = () => {
    if (validMultiIds.length === layers.length) {
      setMultiIds([]);
    } else {
      setMultiIds(layers.map((l) => l.id));
    }
  };

  const handleMove = (dir) => {
    if (!selectedId) return;
    const idx = layers.findIndex((x) => x.id === selectedId);
    if (idx === -1) return;
    const copy = [...layers];
    if (dir === 'up' && idx < layers.length - 1) {
      [copy[idx], copy[idx + 1]] = [copy[idx + 1], copy[idx]];
      onReorderLayers(copy);
    } else if (dir === 'down' && idx > 0) {
      [copy[idx], copy[idx - 1]] = [copy[idx - 1], copy[idx]];
      onReorderLayers(copy);
    }
  };

  const handleRunMerge = async () => {
    if (validMultiIds.length < 2 || merging) return;
    setMerging(true);
    try {
      const done = await onMergeLayers(validMultiIds);
      if (done) {
        setMultiIds([]);
        setMultiMode(false);
      }
    } finally {
      setMerging(false);
    }
  };

  const handleRunGroupMove = () => {
    if (validMultiIds.length < 2) return;
    onStartGroupMove?.(validMultiIds);
    setMultiIds([]);
    setMultiMode(false);
    onClose?.();
  };

  const handleGripDown = (e, id, dispIdx) => {
    if (multiMode || renamingId) return;
    e.stopPropagation();
    const cardEl = e.currentTarget.closest('.px-layer-card');
    const stepH = cardEl ? cardEl.getBoundingClientRect().height + 8 : 66;
    const info = {
      id,
      startY: e.clientY,
      origIdx: dispIdx,
      targetIdx: dispIdx,
      stepH,
      offsetY: 0
    };
    dragRef.current = info;
    setDragState(info);
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handleGripMove = (e) => {
    const d = dragRef.current;
    if (!d) return;
    const dy = e.clientY - d.startY;
    const shift = Math.round(dy / d.stepH);
    const nextIdx = Math.max(0, Math.min(displayLayers.length - 1, d.origIdx + shift));
    const next = { ...d, offsetY: dy, targetIdx: nextIdx };
    dragRef.current = next;
    setDragState(next);
  };

  const handleGripUp = () => {
    const d = dragRef.current;
    dragRef.current = null;
    setDragState(null);
    if (!d || d.targetIdx === d.origIdx) return;

    const reorderedDisplay = [...displayLayers];
    const [moved] = reorderedDisplay.splice(d.origIdx, 1);
    reorderedDisplay.splice(d.targetIdx, 0, moved);
    onReorderLayers(reorderedDisplay.reverse());
  };

  const commitRename = (id) => {
    const trimmed = renameText.trim();
    if (trimmed) {
      onUpdateLayer(id, { label: trimmed });
    }
    setRenamingId(null);
  };

  return (
    <div className="layer-drawer-backdrop" onClick={onClose}>
      <div className="layer-drawer" onClick={(e) => e.stopPropagation()}>
        <div className="layer-drawer-header">
          <span style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
            <Layers size={16} color="#38bdf8" />
            <span>
              {multiMode ? `Select (${validMultiIds.length}/${layers.length})` : `Layers (${layers.length})`}
            </span>
          </span>

          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            {multiMode && layers.length > 0 && (
              <button
                className="chip-btn"
                style={{ padding: '2px 8px', fontSize: 10 }}
                onClick={toggleSelectAll}
              >
                {validMultiIds.length === layers.length ? 'Clear' : 'All'}
              </button>
            )}
            <button className="layer-close-btn" onClick={onClose}>
              <X size={15} />
            </button>
          </div>
        </div>

        <div className="layer-list-container">
          {displayLayers.map((l, dispIdx) => {
            const isSelected = multiMode ? validMultiIds.includes(l.id) : l.id === selectedId;
            const isHidden = l.visible === false;
            const layerTitle =
              l.type === 'text'
                ? l.text
                : l.type === 'shape'
                ? (l.label || `Shape • ${l.shapeId}`)
                : l.label || (l.type === 'sticker' ? 'Sticker' : 'Photo Layer');

            let dragShiftY = 0;
            const isDraggingThis = dragState && dragState.id === l.id;
            if (dragState) {
              if (isDraggingThis) {
                dragShiftY = dragState.offsetY;
              } else if (dragState.origIdx < dragState.targetIdx && dispIdx > dragState.origIdx && dispIdx <= dragState.targetIdx) {
                dragShiftY = -dragState.stepH;
              } else if (dragState.origIdx > dragState.targetIdx && dispIdx >= dragState.targetIdx && dispIdx < dragState.origIdx) {
                dragShiftY = dragState.stepH;
              }
            }

            return (
              <div
                key={l.id}
                className={`px-layer-card ${isSelected ? 'active' : ''}`}
                style={{
                  opacity: isHidden ? 0.5 : 1,
                  transform: dragShiftY ? `translateY(${dragShiftY}px)${isDraggingThis ? ' scale(1.02)' : ''}` : undefined,
                  transition: isDraggingThis ? 'none' : 'transform 0.14s ease',
                  zIndex: isDraggingThis ? 20 : 1,
                  position: 'relative',
                  boxShadow: isDraggingThis ? '0 10px 24px rgba(0,0,0,0.65)' : undefined
                }}
                onClick={multiMode ? () => toggleMultiId(l.id) : undefined}
              >
                <div
                  className="px-layer-left"
                  onClick={(e) => {
                    if (multiMode || renamingId === l.id) return;
                    e.stopPropagation();
                    if (!l.locked) onSelectLayer(l.id);
                  }}
                >
                  <span
                    className="px-drag-grip"
                    onPointerDown={(e) => handleGripDown(e, l.id, dispIdx)}
                    onPointerMove={handleGripMove}
                    onPointerUp={handleGripUp}
                    onPointerCancel={handleGripUp}
                    style={{
                      color: multiMode && isSelected ? '#38bdf8' : isDraggingThis ? '#38bdf8' : '#64748b',
                      touchAction: multiMode ? 'auto' : 'none',
                      cursor: multiMode ? 'pointer' : 'grab',
                      padding: '4px 2px'
                    }}
                  >
                    {multiMode ? (
                      isSelected ? <CheckSquare size={16} /> : <Square size={16} />
                    ) : (
                      <GripVertical size={15} />
                    )}
                  </span>

                  {l.type === 'shape' && (
                    <span
                      style={{
                        width: 24,
                        height: 24,
                        flexShrink: 0,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        background: 'rgba(255,255,255,0.06)',
                        borderRadius: 6,
                        padding: 3
                      }}
                    >
                      {renderShapeSVG(
                        l.shapeId,
                        l.color || '#e2e8f0',
                        0.95,
                        l.strokeEnabled ? (l.strokeColor || '#ffffff') : null,
                        l.strokeEnabled ? 2 : 0,
                        l.customShape,
                        `ld_${l.id}`,
                        Boolean(l.strokeDash),
                        Boolean(l.shapeFillOff)
                      )}
                    </span>
                  )}

                  {(l.type === 'image' || l.type === 'sticker') && l.src && (
                    <img
                      src={l.src}
                      alt=""
                      style={{
                        width: 24,
                        height: 24,
                        objectFit: 'contain',
                        flexShrink: 0,
                        borderRadius: 5,
                        background: 'rgba(255,255,255,0.06)'
                      }}
                    />
                  )}

                  {renamingId === l.id ? (
                    <div style={{ display: 'flex', alignItems: 'center', gap: 4, flex: 1, minWidth: 0 }} onClick={(e) => e.stopPropagation()}>
                      <input
                        type="text"
                        autoFocus
                        value={renameText}
                        onChange={(e) => setRenameText(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') commitRename(l.id);
                          if (e.key === 'Escape') setRenamingId(null);
                        }}
                        style={{
                          flex: 1,
                          minWidth: 0,
                          background: '#0f172a',
                          border: '1px solid #38bdf8',
                          borderRadius: 6,
                          color: '#f8fafc',
                          fontSize: 11,
                          padding: '3px 6px',
                          outline: 'none'
                        }}
                      />
                      <button
                        type="button"
                        className="px-grid-btn"
                        style={{ width: 22, height: 22, color: '#38bdf8' }}
                        onClick={() => commitRename(l.id)}
                      >
                        <Check size={13} />
                      </button>
                    </div>
                  ) : (
                    <span className="px-layer-title">{layerTitle}</span>
                  )}
                </div>

                {!multiMode && (
                  <div className="px-layer-grid">
                    <button
                      className={`px-grid-btn ${l.locked ? 'is-locked' : ''}`}
                      onClick={() => onUpdateLayer(l.id, { locked: !l.locked })}
                      title="Lock/Unlock"
                    >
                      {l.locked ? <Lock size={14} /> : <Unlock size={14} />}
                    </button>
                    <button
                      className="px-grid-btn"
                      onClick={() => {
                        onSelectLayer(l.id);
                        if (l.type === 'text') {
                          onEditText(l);
                        } else {
                          setRenamingId(l.id);
                          setRenameText(layerTitle);
                        }
                      }}
                      title={l.type === 'text' ? 'Edit' : 'Rename'}
                    >
                      <SquarePen size={14} />
                    </button>
                    <button
                      className={`px-grid-btn ${isHidden ? 'is-hidden' : ''}`}
                      onClick={() => onUpdateLayer(l.id, { visible: isHidden })}
                      title="Show/Hide"
                    >
                      {isHidden ? <EyeOff size={14} /> : <Eye size={14} />}
                    </button>
                    <button
                      className="px-grid-btn is-del"
                      onClick={() => onDeleteLayer(l, layerTitle)}
                      title="Delete"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                )}
              </div>
            );
          })}

          {layers.length === 0 && (
            <div style={{ textAlign: 'center', color: '#64748b', fontSize: 12, marginTop: 40 }}>
              No layers found
            </div>
          )}
        </div>

        {!multiMode ? (
          <div className="layer-drawer-footer">
            <button
              className="footer-tool-btn"
              disabled={!selectedId}
              style={{ opacity: selectedId ? 1 : 0.4 }}
              onClick={() => handleMove('up')}
              title="Move Up"
            >
              <ArrowUp size={16} />
            </button>

            <button
              className="footer-tool-btn"
              disabled={!selectedId}
              style={{ opacity: selectedId ? 1 : 0.4 }}
              onClick={() => handleMove('down')}
              title="Move Down"
            >
              <ArrowDown size={16} />
            </button>

            <button
              className="footer-tool-btn"
              disabled={!selectedId}
              style={{ opacity: selectedId ? 1 : 0.4 }}
              onClick={() => selectedId && onDuplicateLayer?.(selectedId)}
              title="Duplicate"
            >
              <Copy size={15} />
            </button>

            <button
              className="footer-tool-btn"
              disabled={layers.length === 0}
              style={{ opacity: layers.length ? 1 : 0.4 }}
              onClick={() => {
                setMultiIds(selectedId ? [selectedId] : []);
                setMultiMode(true);
              }}
              title="Multi Select"
            >
              <CheckSquare size={16} />
            </button>

            <button className="footer-tool-btn" onClick={onClose} title="Done">
              <Check size={16} />
            </button>
          </div>
        ) : (
          <div className="layer-drawer-footer">
            <button
              className={`footer-tool-btn ${validMultiIds.length >= 2 ? 'active' : ''}`}
              style={{ opacity: validMultiIds.length >= 2 && !merging ? 1 : 0.4 }}
              disabled={validMultiIds.length < 2 || merging}
              onClick={handleRunMerge}
              title="Merge Layers"
            >
              <MergeLayersIcon size={16} />
            </button>

            <button
              className={`footer-tool-btn ${validMultiIds.length >= 2 ? 'active' : ''}`}
              style={{ opacity: validMultiIds.length >= 2 ? 1 : 0.4 }}
              disabled={validMultiIds.length < 2}
              onClick={handleRunGroupMove}
              title="Group Move"
            >
              <Move size={15} />
            </button>

            <button
              className="footer-tool-btn"
              style={{
                opacity: validMultiIds.length ? 1 : 0.4,
                ...(allLocked
                  ? { color: '#fbbf24', borderColor: '#fbbf24', background: 'rgba(251, 191, 36, 0.16)' }
                  : {})
              }}
              disabled={!validMultiIds.length}
              onClick={() => onMultiLock(validMultiIds)}
              title={allLocked ? 'Unlock All' : 'Lock All'}
            >
              {allLocked ? <Lock size={15} /> : <Unlock size={15} />}
            </button>

            <button
              className="footer-tool-btn"
              style={{
                opacity: validMultiIds.length ? 1 : 0.4,
                ...(allHidden
                  ? { color: '#f43f5e', borderColor: '#f43f5e', background: 'rgba(244, 63, 94, 0.16)' }
                  : {})
              }}
              disabled={!validMultiIds.length}
              onClick={() => onMultiToggleVisible(validMultiIds)}
              title={allHidden ? 'Show All' : 'Hide All'}
            >
              {allHidden ? <EyeOff size={15} /> : <Eye size={15} />}
            </button>

            <button
              className="footer-tool-btn"
              style={{ color: '#fda4af', opacity: validMultiIds.length ? 1 : 0.4 }}
              disabled={!validMultiIds.length}
              onClick={() => {
                onMultiDelete(validMultiIds, () => {
                  setMultiIds([]);
                  setMultiMode(false);
                });
              }}
              title="Delete Selected"
            >
              <Trash2 size={15} />
            </button>

            <button
              className="footer-tool-btn"
              onClick={() => {
                setMultiMode(false);
                setMultiIds([]);
              }}
              title="Cancel"
            >
              <X size={16} />
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
