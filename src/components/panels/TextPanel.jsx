import React, { useEffect, useState } from 'react';
import {
  Wand2, Copy, ArrowUp, ArrowDown, Move, Grid, Maximize2,
  Square, Palette, Image, Droplet, RotateCw, Type,
  Bold, RefreshCw, AlignCenter, MoveHorizontal,
  ChevronsUpDown, PenTool, Layers, Sun, Sparkles,
  Box, FlipVertical, ArrowLeft, Check, Brush
} from 'lucide-react';
import TextStylePresets from './TextStylePresets';
import TextBasicTools from './TextBasicTools';
import TextEffectTools from './TextEffectTools';

const EFFECT_TOOLS = new Set([
  'curve', 'stroke', 'shadow', 'emboss',
  'perspective', 'rotate3d', 'text3d', 'shadow3d', 'reflection'
]);

const TEXT_NAV_ITEMS = [
  { id: 'presets', label: 'Styles', icon: Wand2 },
  { id: 'copy', label: 'Copy', icon: Copy, instant: true },
  { id: 'copy-style', label: 'Copy Style', icon: Brush, instant: true },
  { id: 'paste-style', label: 'Paste Style', icon: Sparkles, instant: true },
  { id: 'to-front', label: 'To Front', icon: ArrowUp, instant: true },
  { id: 'to-back', label: 'To Back', icon: ArrowDown, instant: true },
  { id: 'position', label: 'Position', icon: Move },
  { id: 'rel-pos', label: 'Relative', icon: Grid },
  { id: 'size', label: 'Size', icon: Maximize2 },
  { id: 'padding', label: 'Padding', icon: Square },
  { id: 'color', label: 'Color', icon: Palette },
  { id: 'texture', label: 'Texture', icon: Image },
  { id: 'opacity', label: 'Opacity', icon: Droplet },
  { id: 'rotate', label: 'Rotate', icon: RotateCw },
  { id: 'font', label: 'Font', icon: Type },
  { id: 'style', label: 'Style', icon: Bold },
  { id: 'curve', label: 'Curve', icon: RefreshCw },
  { id: 'text-bg', label: 'Background', icon: Layers },
  { id: 'align', label: 'Align', icon: AlignCenter },
  { id: 'spacing', label: 'Spacing', icon: MoveHorizontal },
  { id: 'line-spacing', label: 'Line Space', icon: ChevronsUpDown },
  { id: 'stroke', label: 'Stroke', icon: PenTool },
  { id: 'shadow', label: 'Shadow', icon: Sun },
  { id: 'emboss', label: 'Emboss', icon: Sparkles },
  { id: 'perspective', label: 'Perspective', icon: Grid },
  { id: 'rotate3d', label: '3D Rotate', icon: RotateCw },
  { id: 'text3d', label: '3D Text', icon: Box },
  { id: 'shadow3d', label: '3D Shadow', icon: Sun },
  { id: 'reflection', label: 'Reflection', icon: FlipVertical }
];

export default function TextPanel({
  selectedLayer,
  updateLayer,
  onAddText,
  onCopyLayer,
  onMoveLayer,
  copiedStyle,
  onCopyStyle,
  onPasteStyle,
  onRequestDelete
}) {
  const [activeTool, setActiveTool] = useState(null);

  useEffect(() => {
    if (!selectedLayer || selectedLayer.type !== 'text') {
      setActiveTool(null);
    }
  }, [selectedLayer?.id, selectedLayer?.type]);

  if (!selectedLayer || selectedLayer.type !== 'text') {
    return (
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '14px 6px' }}>
        <span style={{ fontSize: 12, color: '#94a3b8' }}>Select a text layer</span>
        <button className="chip-btn active" onClick={onAddText} style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
          <Type size={13} /> + Add Text
        </button>
      </div>
    );
  }

  const canPaste = Boolean(copiedStyle && copiedStyle.kind === 'text');

  const handleNavClick = (item) => {
    if (item.instant) {
      if (item.id === 'copy') onCopyLayer?.(selectedLayer.id);
      if (item.id === 'copy-style') onCopyStyle?.(selectedLayer);
      if (item.id === 'paste-style') onPasteStyle?.(selectedLayer);
      if (item.id === 'to-front') onMoveLayer?.(selectedLayer.id, 'front');
      if (item.id === 'to-back') onMoveLayer?.(selectedLayer.id, 'back');
      return;
    }
    setActiveTool(item.id);
  };

  if (activeTool) {
    const toolMeta = TEXT_NAV_ITEMS.find((t) => t.id === activeTool);
    const isEffect = EFFECT_TOOLS.has(activeTool);

    return (
      <>
        <div className="px-editor-head">
          <button className="px-back-btn" onClick={() => setActiveTool(null)}>
            <ArrowLeft size={13} /> {toolMeta?.label}
          </button>
          <button className="px-back-btn" style={{ background: '#0284c7' }} onClick={() => setActiveTool(null)}>
            <Check size={13} /> Done
          </button>
        </div>
        {activeTool === 'presets' ? (
          <TextStylePresets layer={selectedLayer} updateLayer={updateLayer} onRequestDelete={onRequestDelete} />
        ) : isEffect ? (
          <TextEffectTools tool={activeTool} layer={selectedLayer} updateLayer={updateLayer} />
        ) : (
          <TextBasicTools tool={activeTool} layer={selectedLayer} updateLayer={updateLayer} onRequestDelete={onRequestDelete} />
        )}
      </>
    );
  }

  const visibleItems = TEXT_NAV_ITEMS.filter(
    (item) => !(item.id === 'paste-style' && !canPaste)
  );

  return (
    <div className="px-tool-scroll">
      {visibleItems.map((item) => {
        const Icon = item.icon;
        const isPaste = item.id === 'paste-style';
        return (
          <button
            key={item.id}
            className="px-tool-item"
            style={isPaste ? { borderColor: '#38bdf8', background: 'rgba(56,189,248,0.18)', color: '#38bdf8' } : undefined}
            onClick={() => handleNavClick(item)}
          >
            <Icon size={17} />
            <span>{item.label}</span>
          </button>
        );
      })}
    </div>
  );
}
