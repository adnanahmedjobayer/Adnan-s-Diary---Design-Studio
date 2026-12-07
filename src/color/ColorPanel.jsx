import React from 'react';
import { Sparkles } from 'lucide-react';

export default function ColorPanel() {
  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        textAlign: 'center',
        padding: '16px 12px',
        background: 'linear-gradient(135deg, rgba(30, 41, 59, 0.72) 0%, rgba(15, 23, 42, 0.9) 100%)',
        border: '1px solid rgba(56, 189, 248, 0.28)',
        borderRadius: 14,
        gap: 6
      }}
    >
      <div
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: 6,
          padding: '4px 10px',
          borderRadius: 999,
          background: 'rgba(56, 189, 248, 0.14)',
          border: '1px solid rgba(56, 189, 248, 0.35)',
          color: '#38bdf8',
          fontSize: 10,
          fontWeight: 800,
          letterSpacing: 0.4
        }}
      >
        <Sparkles size={12} /> COMING SOON
      </div>

      <div style={{ fontSize: 14, fontWeight: 800, color: '#f8fafc' }}>
        Online Community
      </div>

      <div style={{ fontSize: 11, color: '#94a3b8', maxWidth: 280, lineHeight: 1.4 }}>
        Explore, share, and download themes, stickers, and designs from creators.
      </div>
    </div>
  );
}
