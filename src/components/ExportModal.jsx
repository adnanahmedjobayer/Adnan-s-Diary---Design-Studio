import React from 'react';
import { Download } from 'lucide-react';

export default function ExportModal({
  open,
  onClose,
  canvasSize,
  exportName,
  setExportName,
  exportFormat,
  setExportFormat,
  exportScale,
  setExportScale,
  exportQuality,
  setExportQuality,
  exporting,
  bgTransparent,
  onConfirm
}) {
  if (!open) return null;

  const baseW = canvasSize?.width || 1080;
  const baseH = canvasSize?.height || 1080;
  const outResW = Math.round(baseW * exportScale);
  const outResH = Math.round(baseH * exportScale);

  return (
    <div className="modal-backdrop" onClick={() => !exporting && onClose()}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <h4 style={{ marginBottom: 10, display: 'flex', alignItems: 'center', gap: 7 }}>
          <Download size={16} color="#38bdf8" /> Save Image ({outResW}x{outResH})
        </h4>

        <div style={{ fontSize: 11, color: '#94a3b8', marginBottom: 4 }}>File Name</div>
        <input
          type="text"
          className="modal-textarea"
          style={{ marginTop: 0, marginBottom: 12, padding: '8px 10px', fontSize: 13 }}
          value={exportName}
          onChange={(e) => setExportName(e.target.value)}
          placeholder="Enter file name..."
        />

        <div style={{ fontSize: 11, color: '#94a3b8', marginBottom: 5 }}>Format</div>
        <div className="px-mini-grid" style={{ marginBottom: 12 }}>
          <button className={`px-toggle-pill ${exportFormat === 'png' ? 'on' : ''}`} onClick={() => setExportFormat('png')}>
            PNG (Transparent / HD)
          </button>
          <button className={`px-toggle-pill ${exportFormat === 'jpg' ? 'on' : ''}`} onClick={() => setExportFormat('jpg')}>
            JPG (Compact)
          </button>
        </div>

        {bgTransparent && exportFormat === 'jpg' && (
          <div style={{ fontSize: 11, color: '#fbbf24', marginBottom: 10, lineHeight: 1.4 }}>
            Note: Transparent background exports with white fill in JPG. Select PNG to keep transparency.
          </div>
        )}

        <div style={{ fontSize: 11, color: '#94a3b8', marginBottom: 5 }}>Resolution</div>
        <div className="px-mini-grid" style={{ marginBottom: exportFormat === 'jpg' ? 12 : 16 }}>
          {[
            { label: `Medium (${Math.round(baseW * 0.75)}px)`, val: 0.75 },
            { label: `Standard (${baseW}px)`, val: 1 },
            { label: `Ultra HD (${baseW * 2}px)`, val: 2 }
          ].map((opt) => (
            <button
              key={opt.val}
              className={`px-toggle-pill ${exportScale === opt.val ? 'on' : ''}`}
              onClick={() => setExportScale(opt.val)}
            >
              {opt.label}
            </button>
          ))}
        </div>

        {exportFormat === 'jpg' && (
          <>
            <div style={{ fontSize: 11, color: '#94a3b8', marginBottom: 5 }}>JPG Quality</div>
            <div className="px-mini-grid" style={{ marginBottom: 16 }}>
              {[
                { label: '60%', val: 0.6 },
                { label: '80%', val: 0.8 },
                { label: '92% (Best)', val: 0.92 },
                { label: '100%', val: 1 }
              ].map((q) => (
                <button
                  key={q.label}
                  className={`px-toggle-pill ${exportQuality === q.val ? 'on' : ''}`}
                  onClick={() => setExportQuality(q.val)}
                >
                  {q.label}
                </button>
              ))}
            </div>
          </>
        )}

        <div className="modal-actions">
          <button className="btn-secondary" disabled={exporting} onClick={onClose}>Cancel</button>
          <button
            className="btn-primary"
            style={{ background: '#0284c7', opacity: exporting ? 0.6 : 1 }}
            disabled={exporting}
            onClick={onConfirm}
          >
            {exporting ? 'Saving...' : 'Save to Device'}
          </button>
        </div>
      </div>
    </div>
  );
}
