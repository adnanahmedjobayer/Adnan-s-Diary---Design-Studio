import React, { useEffect, useMemo, useState } from 'react';
import {
  Wand2, ImagePlus, X, Plus, Copy, ArrowUp, ArrowDown, Move, Grid,
  Maximize2, Palette, Droplet, RotateCw, FlipHorizontal, Square,
  PenTool, Sun, Sparkles, Sliders, RefreshCw, Box, FlipVertical,
  Trash2, ArrowLeft, Check, Eraser, Crop, Brush
} from 'lucide-react';
import { renderShapeSVG } from '../CanvasArea';
import { getLibraryStickers } from '../../library/stickers/loadStickers';
import { deleteUserAsset, getUserAssets, saveUserImageAsset } from '../../utils/userLibrary';
import { showToast } from '../../utils/mediaCache';
import ShapeStylePresets from './ShapeStylePresets';
import ShapeToolsEditor from './ShapeToolsEditor';

export const USEFUL_SHAPES = [
  { id: 'rect-solid', label: 'Box' },
  { id: 'circle-solid', label: 'Circle' },
  { id: 'triangle-solid', label: 'Triangle' },
  { id: 'soft-blob', label: 'Blob' },
  { id: 'brush-stroke', label: 'Brush' },
  { id: 'tape-strip', label: 'Tape' },
  { id: 'polaroid-frame', label: 'Polaroid' },
  { id: 'speech-bubble', label: 'Bubble' },
  { id: 'bookmark-ribbon', label: 'Bookmark' },
  { id: 'star-burst', label: 'Burst' },
  { id: 'islamic-arch', label: 'Mihrab' },
  { id: 'floral-corner', label: 'Floral' },
  { id: 'butterfly', label: 'Butterfly' },
  { id: 'sun-rays', label: 'Sunburst' },
  { id: 'arrow-right', label: 'Arrow' },
  { id: 'sparkle-duo', label: 'Glow' },
  { id: 'divider-flower', label: 'Divider' },
  { id: 'quote-frame', label: 'Frame' },
  { id: 'corner-bracket', label: 'Corner' },
  { id: 'glass-card', label: 'Glass Card' },
  { id: 'heart-outline', label: 'Heart Line' },
  { id: 'heart-solid', label: 'Heart' },
  { id: 'broken-heart', label: 'Broken Heart' },
  { id: 'crescent-moon', label: 'Moon' },
  { id: 'sparkle-stars', label: 'Sparkle' },
  { id: 'ribbon-banner', label: 'Ribbon' },
  { id: 'circle-ring', label: 'Ring' },
  { id: 'diamond-frame', label: 'Diamond' },
  { id: 'leaf-branch', label: 'Leaf' },
  { id: 'quote-marks', label: 'Quotes' },
  { id: 'arch-window', label: 'Arch' },
  { id: 'underline-wave', label: 'Wave' },
  { id: 'hexagon-badge', label: 'Hexagon' },
  { id: 'cloud-mist', label: 'Cloud' },
  { id: 'pill-tag', label: 'Pill' },
  { id: 'crown-minimal', label: 'Crown' }
];

const SHAPE_NAV_ITEMS = [
  { id: 'presets', label: 'Styles', icon: Wand2 },
  { id: 'add-more', label: 'Add New', icon: Plus, instant: true },
  { id: 'copy', label: 'Copy', icon: Copy, instant: true },
  { id: 'copy-style', label: 'Copy Style', icon: Brush, instant: true },
  { id: 'paste-style', label: 'Paste Style', icon: Sparkles, instant: true },
  { id: 'to-front', label: 'To Front', icon: ArrowUp, instant: true },
  { id: 'to-back', label: 'To Back', icon: ArrowDown, instant: true },
  { id: 'delete', label: 'Delete', icon: Trash2, instant: true },
  { id: 'position', label: 'Position', icon: Move },
  { id: 'rel-pos', label: 'Relative', icon: Grid },
  { id: 'size', label: 'Size', icon: Maximize2 },
  { id: 'crop', label: 'Crop', icon: Crop, instant: true },
  { id: 'color', label: 'Color', icon: Palette },
  { id: 'mood', label: 'Mood', icon: Sparkles },
  { id: 'erase-color', label: 'Erase Color', icon: Eraser },
  { id: 'eraser-brush', label: 'Eraser', icon: Brush, instant: true },
  { id: 'opacity', label: 'Opacity', icon: Droplet },
  { id: 'rotate', label: 'Rotate', icon: RotateCw },
  { id: 'flip', label: 'Flip', icon: FlipHorizontal },
  { id: 'radius', label: 'Radius', icon: Square },
  { id: 'stroke', label: 'Stroke', icon: PenTool },
  { id: 'shadow', label: 'Shadow', icon: Sun },
  { id: 'emboss', label: 'Emboss', icon: Sparkles },
  { id: 'brightness', label: 'Filter', icon: Sliders },
  { id: 'blur', label: 'Blur', icon: Droplet },
  { id: 'saturate', label: 'Saturate', icon: Sparkles },
  { id: 'hue', label: 'Hue', icon: RefreshCw },
  { id: 'perspective', label: 'Perspective', icon: Grid },
  { id: 'rotate3d', label: '3D Rotate', icon: RotateCw },
  { id: 'text3d', label: '3D Depth', icon: Box },
  { id: 'shadow3d', label: '3D Shadow', icon: Sun },
  { id: 'reflection', label: 'Reflection', icon: FlipVertical }
];

export default function ShapePanel({
  selectedLayer,
  updateLayer,
  onAddShape,
  onAddCustomShape,
  onOpenShapeBuilder,
  userCustomShapes = [],
  onDeleteCustomShape,
  onAddStickerUrl,
  onCopyLayer,
  onMoveLayer,
  onDeleteSelected,
  onOpenLayerCrop,
  onOpenLayerEraser,
  copiedStyle,
  onCopyStyle,
  onPasteStyle,
  onRequestDelete
}) {
  const [mode, setMode] = useState('shapes');
  const [activeTool, setActiveTool] = useState(null);
  const [forceLibrary, setForceLibrary] = useState(false);
  const [userStickers, setUserStickers] = useState([]);
  const defaultStickers = useMemo(() => getLibraryStickers(), []);

  const isObjectSelected =
    selectedLayer &&
    (selectedLayer.type === 'shape' || selectedLayer.type === 'sticker' || selectedLayer.type === 'image');

  useEffect(() => {
    getUserAssets('stickers').then(setUserStickers);
  }, []);

  useEffect(() => {
    setActiveTool(null);
    if (isObjectSelected) setForceLibrary(false);
  }, [selectedLayer?.id, isObjectSelected]);

  const handleUploadSticker = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const saved = await saveUserImageAsset('stickers', file);
      setUserStickers((prev) => [saved, ...prev]);
      setMode('my-stickers');
      setForceLibrary(false);
      onAddStickerUrl?.(saved.src, saved.name);
    } catch {
      showToast('Failed to load sticker', 'error');
    } finally {
      e.target.value = '';
    }
  };

  const handleDeleteSticker = (e, id) => {
    e.stopPropagation();
    const run = async () => {
      await deleteUserAsset('stickers', id);
      setUserStickers((prev) => prev.filter((s) => s.id !== id));
    };
    if (onRequestDelete) onRequestDelete('Delete this sticker?', run);
    else run();
  };

  if (isObjectSelected && !forceLibrary) {
    if (activeTool) {
      const meta = SHAPE_NAV_ITEMS.find((t) => t.id === activeTool);
      return (
        <>
          <div className="px-editor-head">
            <button className="px-back-btn" onClick={() => setActiveTool(null)}>
              <ArrowLeft size={13} /> {meta?.label}
            </button>
            <button className="px-back-btn" style={{ background: '#0284c7' }} onClick={() => setActiveTool(null)}>
              <Check size={13} /> Done
            </button>
          </div>
          {activeTool === 'presets' ? (
            <ShapeStylePresets layer={selectedLayer} updateLayer={updateLayer} onRequestDelete={onRequestDelete} />
          ) : (
            <ShapeToolsEditor tool={activeTool} layer={selectedLayer} updateLayer={updateLayer} />
          )}
        </>
      );
    }

    const canPaste = Boolean(copiedStyle && copiedStyle.kind !== 'text');
    const isShape = selectedLayer.type === 'shape';
    const visibleNavItems = SHAPE_NAV_ITEMS.filter(
      (item) =>
        !(item.id === 'paste-style' && !canPaste) &&
        !(item.id === 'radius' && isShape) &&
        !(item.id === 'mood' && isShape) &&
        !(item.id === 'erase-color' && isShape) &&
        !(item.id === 'eraser-brush' && isShape)
    );

    return (
      <div className="px-tool-scroll">
        {visibleNavItems.map((item) => {
          const Icon = item.icon;
          const isPaste = item.id === 'paste-style';
          return (
            <button
              key={item.id}
              className="px-tool-item"
              style={isPaste ? { borderColor: '#38bdf8', background: 'rgba(56,189,248,0.18)', color: '#38bdf8' } : undefined}
              onClick={() => {
                if (item.id === 'add-more') return setForceLibrary(true);
                if (item.id === 'copy') return onCopyLayer?.(selectedLayer.id);
                if (item.id === 'copy-style') return onCopyStyle?.(selectedLayer);
                if (item.id === 'paste-style') return onPasteStyle?.(selectedLayer);
                if (item.id === 'to-front') return onMoveLayer?.(selectedLayer.id, 'front');
                if (item.id === 'to-back') return onMoveLayer?.(selectedLayer.id, 'back');
                if (item.id === 'delete') return onDeleteSelected?.();
                if (item.id === 'crop') return onOpenLayerCrop?.();
                if (item.id === 'eraser-brush') return onOpenLayerEraser?.();
                setActiveTool(item.id);
              }}
            >
              <Icon size={17} />
              <span>{item.label}</span>
            </button>
          );
        })}
      </div>
    );
  }

  return (
    <>
      <div className="strip-header" style={{ gap: 8 }}>
        <div
          className="hide-scrollbar"
          style={{ display: 'flex', gap: 5, overflowX: 'auto', flex: 1, minWidth: 0 }}
        >
          {isObjectSelected && (
            <button className="chip-btn active" style={{ padding: '2px 8px', fontSize: 11 }} onClick={() => setForceLibrary(false)}>
              <ArrowLeft size={11} /> Edit
            </button>
          )}
          <button className={`chip-btn ${mode === 'shapes' ? 'active' : ''}`} style={{ padding: '2px 9px', fontSize: 11 }} onClick={() => setMode('shapes')}>
            Shapes
          </button>
          <button className={`chip-btn ${mode === 'my-shapes' ? 'active' : ''}`} style={{ padding: '2px 9px', fontSize: 11 }} onClick={() => setMode('my-shapes')}>
            My Shapes ({userCustomShapes.length})
          </button>
          <button className={`chip-btn ${mode === 'def-stickers' ? 'active' : ''}`} style={{ padding: '2px 9px', fontSize: 11 }} onClick={() => setMode('def-stickers')}>
            Stickers ({defaultStickers.length})
          </button>
          <button className={`chip-btn ${mode === 'my-stickers' ? 'active' : ''}`} style={{ padding: '2px 9px', fontSize: 11 }} onClick={() => setMode('my-stickers')}>
            Mine ({userStickers.length})
          </button>
        </div>

        <label className="chip-btn" style={{ padding: '2px 9px', fontSize: 11, display: 'flex', alignItems: 'center', gap: 4, flexShrink: 0 }}>
          <ImagePlus size={11} /> + Sticker
          <input type="file" accept="image/*,.svg" hidden onChange={handleUploadSticker} />
        </label>
      </div>

      {mode === 'shapes' && (
        <div className="scroll-row">
          <div
            className="shape-item"
            style={{ borderColor: '#38bdf8', background: 'rgba(56,189,248,0.14)', color: '#38bdf8', flexDirection: 'column', minWidth: 52, gap: 2 }}
            title="Create custom shape"
            onClick={() => onOpenShapeBuilder?.()}
          >
            <Plus size={16} />
            <span style={{ fontSize: 9, fontWeight: 700 }}>Build</span>
          </div>

          {USEFUL_SHAPES.map((sh) => (
            <div key={sh.id} className="shape-item" title={sh.label} onClick={() => { setForceLibrary(false); onAddShape(sh.id); }}>
              <div style={{ width: 26, height: 26 }}>{renderShapeSVG(sh.id, '#e2e8f0', 0.95)}</div>
            </div>
          ))}
        </div>
      )}

      {mode === 'my-shapes' && (
        <div className="scroll-row" style={{ paddingTop: 4 }}>
          <div
            className="shape-item"
            style={{ borderColor: '#38bdf8', background: 'rgba(56,189,248,0.14)', color: '#38bdf8', flexDirection: 'column', minWidth: 52, gap: 2 }}
            onClick={() => onOpenShapeBuilder?.()}
          >
            <Plus size={16} />
            <span style={{ fontSize: 9, fontWeight: 700 }}>New</span>
          </div>

          {userCustomShapes.map((sh) => (
            <div
              key={sh.id}
              className="shape-item"
              style={{ position: 'relative' }}
              title={sh.label}
              onClick={() => {
                setForceLibrary(false);
                onAddCustomShape?.({ customShape: sh.customShape, color: sh.color || '#fda4af', label: sh.label });
              }}
            >
              <div style={{ width: 28, height: 28 }}>
                {renderShapeSVG('custom', sh.color || '#e2e8f0', 0.95, null, 0, sh.customShape)}
              </div>
              <button
                className="asset-del-btn"
                title="Delete"
                onClick={(e) => {
                  e.stopPropagation();
                  onDeleteCustomShape?.(sh);
                }}
              >
                <X size={10} />
              </button>
            </div>
          ))}

          {userCustomShapes.length === 0 && (
            <div style={{ fontSize: 11, color: '#64748b', padding: '12px 4px' }}>
              No saved custom shapes yet.
            </div>
          )}
        </div>
      )}

      {mode === 'def-stickers' && (
        <div className="scroll-row">
          {defaultStickers.map((st) => (
            <div key={st.id} className="shape-item" title={st.name} onClick={() => { setForceLibrary(false); onAddStickerUrl?.(st.src, st.name); }}>
              <img src={st.src} alt={st.name} style={{ width: 30, height: 30, objectFit: 'contain' }} />
            </div>
          ))}
          {defaultStickers.length === 0 && (
            <div style={{ fontSize: 11, color: '#64748b', padding: '12px 4px' }}>No default stickers found.</div>
          )}
        </div>
      )}

      {mode === 'my-stickers' && (
        <div className="scroll-row" style={{ paddingTop: 4 }}>
          {userStickers.map((st) => (
            <div key={st.id} className="shape-item" style={{ position: 'relative' }} title={st.name} onClick={() => { setForceLibrary(false); onAddStickerUrl?.(st.src, st.name); }}>
              <img src={st.src} alt={st.name} style={{ width: 30, height: 30, objectFit: 'contain' }} />
              <button className="asset-del-btn" title="Delete" onClick={(e) => handleDeleteSticker(e, st.id)}><X size={10} /></button>
            </div>
          ))}
          {userStickers.length === 0 && (
            <div style={{ fontSize: 11, color: '#64748b', padding: '12px 4px' }}>Tap "+ Sticker" to add your own.</div>
          )}
        </div>
      )}
    </>
  );
}
