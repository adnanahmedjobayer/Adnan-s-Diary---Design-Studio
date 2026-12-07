import React from 'react';
import { FolderOpen, Sparkles } from 'lucide-react';

export default function ThemePanel({
  themes,
  drafts = [],
  onApplyTheme,
  onOpenDrafts
}) {
  const latestThumb = drafts[0]?.thumbnail || null;

  return (
    <>
      <div className="strip-header">
        <span><Sparkles size={11} style={{ display: 'inline' }} /> Themes ({themes.length})</span>
        <span>Tap to apply</span>
      </div>

      <div className="scroll-row" style={{ alignItems: 'flex-start' }}>
        <div
          onClick={onOpenDrafts}
          style={{
            width: 68,
            flexShrink: 0,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: 4,
            cursor: 'pointer'
          }}
        >
          <div
            className="theme-card"
            style={{
              width: 68,
              height: 68,
              minWidth: 68,
              background: 'linear-gradient(135deg, #172554 0%, #0f172a 100%)',
              borderColor: '#38bdf8'
            }}
          >
            {latestThumb ? (
              <img
                src={latestThumb}
                alt="Drafts"
                style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover', opacity: 0.78 }}
              />
            ) : (
              <FolderOpen size={22} color="#38bdf8" style={{ zIndex: 2 }} />
            )}
          </div>
          <span
            style={{
              fontSize: 10,
              fontWeight: 700,
              color: '#38bdf8',
              width: '100%',
              textAlign: 'center',
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis'
            }}
          >
            Drafts ({drafts.length})
          </span>
        </div>

        {themes.map((th) => (
          <div
            key={th.id}
            onClick={() => onApplyTheme(th)}
            style={{
              width: 68,
              flexShrink: 0,
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: 4,
              cursor: 'pointer'
            }}
          >
            <div
              className="theme-card"
              style={{
                width: 68,
                height: 68,
                minWidth: 68,
                background: th.bg?.gradient || '#1e293b'
              }}
            >
              {th.thumbnail ? (
                <img
                  src={th.thumbnail}
                  alt={th.title}
                  style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover' }}
                />
              ) : th.bg?.useImage ? (
                <img
                  src={th.bg.imageSrc}
                  alt=""
                  style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover', opacity: 0.45 }}
                />
              ) : (
                <div className="theme-shimmer" />
              )}
            </div>
            <span
              style={{
                fontSize: 10,
                fontWeight: 600,
                color: '#cbd5e1',
                width: '100%',
                textAlign: 'center',
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis'
              }}
            >
              {th.title}
            </span>
          </div>
        ))}

        {themes.length === 0 && (
          <div style={{ fontSize: 11, color: '#64748b', padding: '24px 8px' }}>
            No default themes found.
          </div>
        )}
      </div>
    </>
  );
}
