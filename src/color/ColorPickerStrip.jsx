import React, { Suspense, lazy, useEffect, useState } from 'react';
import { Plus, X } from 'lucide-react';
import {
  DEFAULT_SOLIDS,
  DEFAULT_GRADIENTS,
  getUserSolids,
  saveUserSolid,
  deleteUserSolid,
  getUserGradients,
  saveUserGradient,
  deleteUserGradient,
  gradientToCss,
  subscribePalette
} from './colorPalette';
import './ColorStudio.css';

const ColorPickerModal = lazy(() => import('./ColorPickerModal'));
const GradientEditorModal = lazy(() => import('./GradientEditorModal'));

export default function ColorPickerStrip({
  allowGradient = false,
  colorMode = 'solid',
  solidValue = '#f8fafc',
  gradientCss = '',
  onSelectSolid,
  onSelectGradient,
  onModeChange
}) {
  const [tab, setTab] = useState(colorMode === 'gradient' && allowGradient ? 'gradient' : 'solid');
  const [userSolids, setUserSolids] = useState(() => getUserSolids());
  const [userGrads, setUserGrads] = useState(() => getUserGradients());
  const [pickerOpen, setPickerOpen] = useState(false);
  const [gradModalOpen, setGradModalOpen] = useState(false);

  useEffect(() => {
    const sync = () => {
      setUserSolids(getUserSolids());
      setUserGrads(getUserGradients());
    };
    return subscribePalette(sync);
  }, []);

  useEffect(() => {
    if (allowGradient) {
      setTab(colorMode === 'gradient' ? 'gradient' : 'solid');
    } else {
      setTab('solid');
    }
  }, [colorMode, allowGradient]);

  const switchTab = (nextTab) => {
    setTab(nextTab);
    onModeChange?.(nextTab);
  };

  const handleApplyGradientModal = (gradObj) => {
    const saved = saveUserGradient(gradObj);
    const css = gradObj.css || saved.css || gradientToCss(saved);
    onSelectGradient?.({
      ...saved,
      color1: gradObj.stops?.[0]?.color || '#fda4af',
      color2: gradObj.stops?.[gradObj.stops.length - 1]?.color || '#38bdf8',
      css
    });
    setGradModalOpen(false);
  };

  return (
    <div>
      {allowGradient && (
        <div className="px-mini-grid" style={{ marginBottom: 6 }}>
          <button
            className={`px-toggle-pill ${tab === 'solid' ? 'on' : ''}`}
            onClick={() => switchTab('solid')}
          >
            Solid
          </button>
          <button
            className={`px-toggle-pill ${tab === 'gradient' ? 'on' : ''}`}
            onClick={() => switchTab('gradient')}
          >
            Gradient
          </button>
        </div>
      )}

      {tab === 'solid' ? (
        <div className="scroll-row" style={{ paddingTop: 6 }}>
          <button
            className="chip-btn"
            style={{
              width: 28,
              height: 28,
              padding: 0,
              borderRadius: '50%',
              borderColor: '#38bdf8',
              color: '#38bdf8',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0
            }}
            title="Custom Color"
            onClick={() => setPickerOpen(true)}
          >
            <Plus size={14} />
          </button>

          {userSolids.map((c) => (
            <div key={`us-${c}`} style={{ position: 'relative', flexShrink: 0 }}>
              <button
                className="cp-checker"
                onClick={() => onSelectSolid?.(c)}
                style={{
                  width: 26,
                  height: 26,
                  borderRadius: '50%',
                  padding: 0,
                  overflow: 'hidden',
                  border:
                    solidValue?.toLowerCase() === c.toLowerCase()
                      ? '2px solid #fff'
                      : '1px solid rgba(255,255,255,0.25)',
                  cursor: 'pointer',
                  display: 'block'
                }}
              >
                <span style={{ display: 'block', width: '100%', height: '100%', background: c }} />
              </button>
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  deleteUserSolid(c);
                }}
                title="Delete"
                style={{
                  position: 'absolute',
                  top: -4,
                  right: -4,
                  width: 13,
                  height: 13,
                  borderRadius: '50%',
                  background: '#e11d48',
                  color: '#fff',
                  border: '1px solid #0f172a',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  padding: 0,
                  cursor: 'pointer'
                }}
              >
                <X size={8} />
              </button>
            </div>
          ))}

          {DEFAULT_SOLIDS.map((c) => (
            <button
              key={`ds-${c}`}
              onClick={() => onSelectSolid?.(c)}
              style={{
                width: 26,
                height: 26,
                borderRadius: '50%',
                background: c,
                border:
                  solidValue?.toLowerCase() === c.toLowerCase()
                    ? '2px solid #fff'
                    : '1px solid rgba(255,255,255,0.22)',
                flexShrink: 0,
                cursor: 'pointer'
              }}
            />
          ))}
        </div>
      ) : (
        <div className="scroll-row" style={{ paddingTop: 6 }}>
          <button
            className="chip-btn"
            style={{
              width: 28,
              height: 28,
              padding: 0,
              borderRadius: '50%',
              borderColor: '#38bdf8',
              color: '#38bdf8',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0
            }}
            title="Gradient Editor"
            onClick={() => setGradModalOpen(true)}
          >
            <Plus size={14} />
          </button>

          {userGrads.map((g) => {
            const css = g.css || gradientToCss(g);
            return (
              <div key={g.id} style={{ position: 'relative', flexShrink: 0 }}>
                <button
                  className="cp-checker"
                  onClick={() =>
                    onSelectGradient?.({
                      ...g,
                      color1: g.stops?.[0]?.color || '#fda4af',
                      color2: g.stops?.[g.stops.length - 1]?.color || '#38bdf8',
                      css
                    })
                  }
                  style={{
                    width: 28,
                    height: 28,
                    borderRadius: '50%',
                    padding: 0,
                    overflow: 'hidden',
                    border:
                      gradientCss === css
                        ? '2px solid #fff'
                        : '1px solid rgba(255,255,255,0.28)',
                    cursor: 'pointer',
                    display: 'block'
                  }}
                >
                  <span style={{ display: 'block', width: '100%', height: '100%', background: css }} />
                </button>
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    deleteUserGradient(g.id);
                  }}
                  title="Delete"
                  style={{
                    position: 'absolute',
                    top: -4,
                    right: -4,
                    width: 13,
                    height: 13,
                    borderRadius: '50%',
                    background: '#e11d48',
                    color: '#fff',
                    border: '1px solid #0f172a',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    padding: 0,
                    cursor: 'pointer'
                  }}
                >
                  <X size={8} />
                </button>
              </div>
            );
          })}

          {DEFAULT_GRADIENTS.map((g) => {
            const css = gradientToCss(g);
            return (
              <button
                key={g.id}
                className="cp-checker"
                title={g.label}
                onClick={() =>
                  onSelectGradient?.({
                    ...g,
                    color1: g.stops[0].color,
                    color2: g.stops[g.stops.length - 1].color,
                    css
                  })
                }
                style={{
                  width: 28,
                  height: 28,
                  borderRadius: '50%',
                  padding: 0,
                  overflow: 'hidden',
                  border:
                    gradientCss === css
                      ? '2px solid #fff'
                      : '1px solid rgba(255,255,255,0.25)',
                  flexShrink: 0,
                  cursor: 'pointer'
                }}
              >
                <span style={{ display: 'block', width: '100%', height: '100%', background: css }} />
              </button>
            );
          })}
        </div>
      )}

      {pickerOpen && (
        <Suspense fallback={null}>
          <ColorPickerModal
            initialColor={solidValue || '#ffc107'}
            allowAlpha={true}
            showSaveBtn={false}
            onCancel={() => setPickerOpen(false)}
            onApply={(nextColor) => {
              saveUserSolid(nextColor);
              onSelectSolid?.(nextColor);
              setPickerOpen(false);
            }}
          />
        </Suspense>
      )}

      {gradModalOpen && (
        <Suspense fallback={null}>
          <GradientEditorModal
            initialGradient={gradientCss}
            onCancel={() => setGradModalOpen(false)}
            onApply={handleApplyGradientModal}
          />
        </Suspense>
      )}
    </div>
  );
}
