import React from 'react';
import { FolderOpen, Plus, X } from 'lucide-react';

export default function DraftsModal({
  open,
  drafts = [],
  onClose,
  onSaveCurrent,
  onOpenDraft,
  onDeleteDraft
}) {
  if (!open) return null;

  return (
    <div className="modal-backdrop" style={{ zIndex: 215, padding: 12 }} onClick={onClose}>
      <div
        className="modal-card"
        style={{ maxWidth: 390, maxHeight: '86dvh', display: 'flex', flexDirection: 'column', padding: 14 }}
        onClick={(e) => e.stopPropagation()}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
          <span style={{ fontSize: 14, fontWeight: 800, color: '#f8fafc', display: 'flex', alignItems: 'center', gap: 7 }}>
            <FolderOpen size={16} color="#38bdf8" /> Drafts ({drafts.length})
          </span>

          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <button
              type="button"
              className="chip-btn active"
              style={{ padding: '4px 10px', fontSize: 11, display: 'flex', alignItems: 'center', gap: 4, borderColor: '#38bdf8', background: '#0284c7' }}
              onClick={onSaveCurrent}
            >
              <Plus size={13} /> Save Current
            </button>
            <button type="button" className="layer-close-btn" onClick={onClose}>
              <X size={15} />
            </button>
          </div>
        </div>

        <div style={{ flex: 1, overflowY: 'auto', paddingRight: 2 }}>
          {drafts.length === 0 ? (
            <div style={{ textAlign: 'center', padding: '34px 12px', color: '#94a3b8', fontSize: 12 }}>
              <div style={{ marginBottom: 12 }}>No saved drafts yet.</div>
              <button
                type="button"
                className="btn-primary"
                style={{ background: '#0284c7', fontSize: 12 }}
                onClick={onSaveCurrent}
              >
                Save Current Project
              </button>
            </div>
          ) : (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 10 }}>
              {drafts.map((d) => (
                <div
                  key={d.id}
                  onClick={() => onOpenDraft?.(d)}
                  style={{
                    position: 'relative',
                    background: 'rgba(15, 23, 42, 0.72)',
                    border: '1px solid rgba(255, 255, 255, 0.12)',
                    borderRadius: 12,
                    padding: 6,
                    cursor: 'pointer',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 6
                  }}
                >
                  <button
                    type="button"
                    className="asset-del-btn"
                    title="Delete"
                    onClick={(e) => {
                      e.stopPropagation();
                      onDeleteDraft?.(d);
                    }}
                  >
                    <X size={10} />
                  </button>

                  <div
                    className="canvas-transparent-bg"
                    style={{
                      width: '100%',
                      aspectRatio: '1 / 1',
                      borderRadius: 8,
                      overflow: 'hidden',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center'
                    }}
                  >
                    {d.thumbnail ? (
                      <img
                        src={d.thumbnail}
                        alt={d.title}
                        style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
                      />
                    ) : (
                      <FolderOpen size={24} color="#475569" />
                    )}
                  </div>

                  <div
                    style={{
                      fontSize: 11,
                      fontWeight: 700,
                      color: '#e2e8f0',
                      textAlign: 'center',
                      whiteSpace: 'nowrap',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      padding: '0 2px'
                    }}
                  >
                    {d.title}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
