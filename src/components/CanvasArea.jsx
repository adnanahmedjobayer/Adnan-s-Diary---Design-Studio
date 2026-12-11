import React, { memo, useEffect, useMemo, useRef, useState } from 'react';
import { RotateCw, Check, X, Eraser, Minus, Plus, RotateCcw, ArrowDownRight, Move } from 'lucide-react';
import { getTextNaturalMaxWidth, TextLayerContent } from '../utils/textRenderer';
import { getPatternCssStyle } from '../utils/patternMaker';
import { hasBgTransparency, parseGradientCss, splitSvgStopColor } from '../color/colorPalette';
import { resolveMoodFilter } from '../utils/moodFilters';
import {
  collectOtherLayerTargets,
  computeMoveGuides,
  computeRotateSnap,
  triggerHapticTick
} from '../utils/smartGuides';
import { CanvasSmartGuides, CanvasSmartHud } from './CanvasSmartGuides';
import WatermarkOverlay from './WatermarkOverlay';

export const renderShapeSVG = (
  shapeId,
  color = '#ffffff',
  opacity = 0.85,
  strokeColor = null,
  strokeWidth = 0,
  customShape = null,
  uidSeed = null,
  strokeDash = false,
  shapeFillOff = false
) => {
  const props = {
    xmlns: 'http://www.w3.org/2000/svg',
    width: '100%',
    height: '100%',
    viewBox: '0 0 100 100',
    preserveAspectRatio: 'none',
    style: { opacity, display: 'block', overflow: 'visible' }
  };

  const parsedGrad =
    typeof color === 'string' && (color.includes('linear-gradient') || color.includes('radial-gradient'))
      ? parseGradientCss(color)
      : null;

  let gradDef = null;
  let fillCol = color;

  if (parsedGrad) {
    let gid = '';
    if (uidSeed) {
      gid = `shg_${String(uidSeed).replace(/[^a-zA-Z0-9_-]/g, '')}`;
    } else {
      let h = 0;
      for (let i = 0; i < color.length; i++) {
        h = ((h << 5) - h + color.charCodeAt(i)) | 0;
      }
      gid = `shg_${Math.abs(h).toString(36)}`;
    }

    if (parsedGrad.type === 'radial') {
      gradDef = (
        <defs>
          <radialGradient
            id={gid}
            gradientUnits="userSpaceOnUse"
            cx={parsedGrad.cx ?? 50}
            cy={parsedGrad.cy ?? 50}
            r={65}
          >
            {parsedGrad.stops.map((st, idx) => {
              const s = splitSvgStopColor(st.color);
              return (
                <stop key={idx} offset={`${Math.max(0, Math.min(100, st.pos))}%`} stopColor={s.color} stopOpacity={s.opacity} />
              );
            })}
          </radialGradient>
        </defs>
      );
    } else {
      const rad = (((parsedGrad.angle ?? 135) - 90) * Math.PI) / 180;
      const dx = Math.cos(rad) * 50;
      const dy = Math.sin(rad) * 50;

      gradDef = (
        <defs>
          <linearGradient
            id={gid}
            gradientUnits="userSpaceOnUse"
            x1={Number((50 - dx).toFixed(2))}
            y1={Number((50 - dy).toFixed(2))}
            x2={Number((50 + dx).toFixed(2))}
            y2={Number((50 + dy).toFixed(2))}
          >
            {parsedGrad.stops.map((st, idx) => {
              const s = splitSvgStopColor(st.color);
              return (
                <stop key={idx} offset={`${Math.max(0, Math.min(100, st.pos))}%`} stopColor={s.color} stopOpacity={s.opacity} />
              );
            })}
          </linearGradient>
        </defs>
      );
    }
    fillCol = `url(#${gid})`;
  }

  const wrapSvg = (inner, extraProps = {}) => (
    <svg {...props} {...extraProps}>
      {gradDef}
      {inner}
    </svg>
  );

  if (shapeId === 'custom' && customShape?.d) {
    const fillOp = shapeFillOff ? 0 : (customShape.fillOpacity ?? 1);
    const fillAttr = fillOp <= 0 ? 'none' : fillCol;
    const hasExtStroke = strokeColor && strokeWidth > 0;
    const useBorder = hasExtStroke || customShape.hasBorder || shapeFillOff;
    const borderCol = hasExtStroke ? strokeColor : useBorder ? fillCol : 'none';
    const borderW = hasExtStroke ? strokeWidth : useBorder ? (customShape.defaultStrokeWidth ?? 2.8) : 0;
    const isDashed = Boolean(strokeDash || customShape.strokeDash);

    return wrapSvg(
      <path
        d={customShape.d}
        fill={fillAttr}
        fillOpacity={fillOp}
        fillRule={customShape.fillRule || 'nonzero'}
        stroke={borderCol}
        strokeWidth={borderW}
        strokeDasharray={isDashed ? '6 4' : undefined}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    );
  }

  const hasStroke = Boolean(strokeColor && strokeWidth > 0);
  const dashProps = strokeDash ? { strokeDasharray: '6 4', strokeLinecap: 'round' } : {};
  const extraStroke = hasStroke
    ? { stroke: strokeColor, strokeWidth, ...dashProps }
    : shapeFillOff
    ? { stroke: fillCol, strokeWidth: 2.8, ...dashProps }
    : {};
  const borderCol = hasStroke ? strokeColor : fillCol;
  const getW = (def) => (hasStroke ? strokeWidth : def);
  const solidFill = shapeFillOff ? 'none' : fillCol;

  switch (shapeId) {
    case 'swash-flourish':
      return wrapSvg(
        <path d="M6 66 C20 34 40 24 58 40 C74 54 88 46 94 26 C88 40 74 44 60 30 C40 12 18 24 6 66 Z M78 62 C70 72 54 74 44 66 C56 68 68 64 78 62 Z" fill={solidFill} {...extraStroke} />
      );
    case 'swash-curl':
      return wrapSvg(
        <path d="M12 72 C14 34 44 16 74 26 C88 31 92 48 80 56 C70 62 60 54 64 44 C68 36 78 40 76 48 C82 38 72 28 54 28 C34 28 22 44 18 72 Z" fill={solidFill} {...extraStroke} />
      );
    case 'swash-underline':
      return wrapSvg(
        <path d="M6 58 Q36 32 76 44 Q88 48 95 40 Q82 54 62 50 Q32 42 6 58 Z" fill={solidFill} {...extraStroke} />
      );
    case 'doodle-heart':
      return wrapSvg(
        <path d="M50 84 C24 66 10 46 18 26 C26 10 44 16 50 30 C56 14 74 10 82 28 C90 48 74 68 50 84 Z M32 24 C22 28 18 42 28 54" fill="none" stroke={borderCol} strokeWidth={getW(3.5)} strokeLinecap="round" strokeLinejoin="round" {...dashProps} />
      );
    case 'winged-heart':
      return wrapSvg(
        <>
          <path d="M50 76 C30 62 24 48 32 36 C38 28 46 32 50 40 C54 32 62 28 68 36 C76 48 70 62 50 76 Z" fill={solidFill} {...extraStroke} />
          <path d="M28 46 C14 40 6 28 10 20 C18 26 24 30 30 36 M24 54 C12 52 8 44 10 38 M72 46 C86 40 94 28 90 20 C82 26 76 30 70 36 M76 54 C88 52 92 44 90 38" fill="none" stroke={borderCol} strokeWidth={getW(2.8)} strokeLinecap="round" {...dashProps} />
        </>
      );
    case 'dove-bird':
      return wrapSvg(
        <path d="M88 26 C72 26 62 34 54 44 C48 26 32 14 14 12 C22 24 26 36 28 46 C18 44 10 46 6 52 C18 54 26 56 34 62 C26 70 18 76 12 84 C28 80 42 74 52 64 C62 62 72 56 78 46 C84 42 90 36 94 32 C90 30 89 28 88 26 Z" fill={solidFill} {...extraStroke} />
      );
    case 'bird-flock':
      return wrapSvg(
        <>
          <path d="M18 46 Q26 34 34 44 Q42 34 50 46 Q42 40 34 48 Q26 40 18 46 Z" fill={solidFill} {...extraStroke} />
          <path d="M54 28 Q60 18 66 26 Q72 18 78 28 Q72 23 66 30 Q60 23 54 28 Z" fill={solidFill} {...extraStroke} />
          <path d="M44 68 Q52 58 60 66 Q68 58 76 68 Q68 62 60 70 Q52 62 44 68 Z" fill={solidFill} {...extraStroke} />
        </>
      );
    case 'paint-splatter':
      return wrapSvg(
        <>
          <path d="M12 42 Q32 32 54 38 T90 36 L86 64 Q64 70 42 62 T14 60 Z" fill={solidFill} {...extraStroke} />
          <circle cx="16" cy="24" r="3" fill={solidFill} />
          <circle cx="84" cy="76" r="3.5" fill={solidFill} />
          <circle cx="72" cy="22" r="2" fill={solidFill} />
        </>
      );
    case 'sketch-arrow':
      return wrapSvg(
        <path d="M12 68 Q38 42 82 34 M66 22 L84 34 L72 52" fill="none" stroke={borderCol} strokeWidth={getW(3.5)} strokeLinecap="round" strokeLinejoin="round" {...dashProps} />
      );
    case 'rect-solid':
      return wrapSvg(
        <rect x="6" y="6" width="88" height="88" rx="14" fill={solidFill} {...extraStroke} />
      );
    case 'circle-solid':
      return wrapSvg(
        <circle cx="50" cy="50" r="44" fill={solidFill} {...extraStroke} />
      );
    case 'triangle-solid':
      return wrapSvg(
        <polygon points="50,6 94,90 6,90" fill={solidFill} strokeLinejoin="round" {...extraStroke} />
      );
    case 'soft-blob':
      return wrapSvg(
        <path d="M55 8 C78 6 93 25 91 49 C89 74 72 93 48 92 C23 91 6 72 8 47 C10 22 31 10 55 8 Z" fill={solidFill} {...extraStroke} />
      );
    case 'brush-stroke':
      return wrapSvg(
        <path d="M6 34 Q25 22 50 28 T94 30 L91 68 Q68 76 46 69 T9 66 Z" fill={solidFill} strokeLinejoin="round" {...extraStroke} />
      );
    case 'tape-strip':
      return wrapSvg(
        <path d="M6 26 L94 26 L88 38 L94 50 L88 62 L94 74 L6 74 L12 62 L6 50 L12 38 Z" fill={solidFill} fillOpacity={shapeFillOff ? 0 : 0.72} stroke={borderCol} strokeWidth={getW(1.8)} {...dashProps} />
      );
    case 'polaroid-frame':
      return wrapSvg(
        <>
          <rect x="8" y="6" width="84" height="88" rx="4" fill="none" stroke={borderCol} strokeWidth={getW(3)} {...dashProps} />
          <rect x="16" y="14" width="68" height="54" rx="2" fill={solidFill} fillOpacity={shapeFillOff ? 0 : 0.16} stroke={borderCol} strokeWidth="1.5" />
        </>
      );
    case 'speech-bubble':
      return wrapSvg(
        <path d="M10 14 H90 A6 6 0 0 1 96 20 V66 A6 6 0 0 1 90 72 H38 L22 88 V72 H10 A6 6 0 0 1 4 66 V20 A6 6 0 0 1 10 14 Z" fill={solidFill} fillOpacity={shapeFillOff ? 0 : 0.25} stroke={borderCol} strokeWidth={getW(2.8)} strokeLinejoin="round" {...dashProps} />
      );
    case 'bookmark-ribbon':
      return wrapSvg(
        <path d="M20 8 H80 V92 L50 72 L20 92 Z" fill={solidFill} strokeLinejoin="round" {...extraStroke} />
      );
    case 'star-burst':
      return wrapSvg(
        <polygon points="50,4 59,18 75,11 75,27 91,31 82,45 94,58 78,65 82,82 65,80 58,95 46,82 31,91 30,74 12,75 20,59 6,48 21,39 14,22 31,24 37,7 49,18" fill={solidFill} strokeLinejoin="round" {...extraStroke} />
      );
    case 'islamic-arch':
      return wrapSvg(
        <path d="M14 94 V48 C14 26 32 14 50 6 C68 14 86 26 86 48 V94 H74 V50 C74 34 62 24 50 18 C38 24 26 34 26 50 V94 Z" fill={solidFill} {...extraStroke} />
      );
    case 'floral-corner':
      return wrapSvg(
        <>
          <path d="M10 90 V24 Q10 10 24 10 H90" fill="none" stroke={borderCol} strokeWidth={getW(3)} strokeLinecap="round" {...dashProps} />
          <circle cx="24" cy="24" r="6" fill={solidFill} {...extraStroke} />
          <path d="M24 38 Q36 36 38 24" fill="none" stroke={borderCol} strokeWidth={getW(2)} {...dashProps} />
        </>
      );
    case 'butterfly':
      return wrapSvg(
        <>
          <path d="M50 42 C36 14 8 14 14 44 C18 60 36 56 50 52 C64 56 82 60 86 44 C92 14 64 14 50 42 Z" fill={solidFill} {...extraStroke} />
          <path d="M50 52 C36 58 20 74 28 84 C36 90 46 74 50 60 C54 74 64 90 72 84 C80 74 64 58 50 52 Z" fill={solidFill} opacity="0.82" {...extraStroke} />
        </>
      );
    case 'sun-rays':
      return wrapSvg(
        <>
          <circle cx="50" cy="50" r="22" fill={solidFill} {...extraStroke} />
          <path d="M50 6 V18 M50 82 V94 M6 50 H18 M82 50 H94 M19 19 L28 28 M72 72 L81 81 M81 19 L72 28 M28 72 L19 81" stroke={borderCol} strokeWidth={getW(3.5)} strokeLinecap="round" {...dashProps} />
        </>
      );
    case 'arrow-right':
      return wrapSvg(
        <path d="M8 38 H56 V18 L92 50 L56 82 V62 H8 Z" fill={solidFill} strokeLinejoin="round" {...extraStroke} />
      );
    case 'sparkle-duo':
      return wrapSvg(
        <>
          <path d="M40 12 L46 38 L72 44 L46 50 L40 76 L34 50 L8 44 L34 38 Z" fill={solidFill} {...extraStroke} />
          <path d="M76 14 L79 26 L91 29 L79 32 L76 44 L73 32 L61 29 L73 26 Z" fill={solidFill} {...extraStroke} />
        </>
      );
    case 'divider-flower':
      return wrapSvg(
        <>
          <line x1="5" y1="50" x2="38" y2="50" stroke={borderCol} strokeWidth={getW(2.5)} strokeLinecap="round" {...dashProps} />
          <circle cx="50" cy="50" r="6" fill="none" stroke={borderCol} strokeWidth={getW(2.5)} {...dashProps} />
          <circle cx="50" cy="50" r="2" fill={solidFill} />
          <line x1="62" y1="50" x2="95" y2="50" stroke={borderCol} strokeWidth={getW(2.5)} strokeLinecap="round" {...dashProps} />
        </>
      );
    case 'quote-frame':
      return wrapSvg(
        <>
          <rect x="4" y="4" width="92" height="92" rx="12" fill="none" stroke={borderCol} strokeWidth={getW(2.5)} {...dashProps} />
          <rect x="9" y="9" width="82" height="82" rx="8" fill="none" stroke={borderCol} strokeWidth="1" strokeDasharray="4 3" />
        </>
      );
    case 'corner-bracket':
      return wrapSvg(
        <path d="M5 25 L5 5 L25 5 M75 5 L95 5 L95 25 M95 75 L95 95 L75 95 M25 95 L5 95 L5 75" fill="none" stroke={borderCol} strokeWidth={getW(3.5)} strokeLinecap="round" {...dashProps} />
      );
    case 'glass-card':
      return wrapSvg(
        <rect x="2" y="2" width="96" height="96" rx="16" fill={solidFill} fillOpacity={shapeFillOff ? 0 : 0.16} stroke={borderCol} strokeWidth={getW(2)} {...dashProps} />
      );
    case 'heart-outline':
      return wrapSvg(
        <path d="M50 85 C20 62 8 42 20 25 C30 12 45 18 50 30 C55 18 70 12 80 25 C92 42 80 62 50 85 Z" fill="none" stroke={borderCol} strokeWidth={getW(3.5)} {...dashProps} />
      );
    case 'heart-solid':
      return wrapSvg(
        <path d="M50 85 C20 62 8 42 20 25 C30 12 45 18 50 30 C55 18 70 12 80 25 C92 42 80 62 50 85 Z" fill={solidFill} {...extraStroke} />
      );
    case 'crescent-moon':
      return wrapSvg(
        <path d="M62 15 A36 36 0 1 0 85 72 A28 28 0 1 1 62 15 Z" fill={solidFill} {...extraStroke} />
      );
    case 'sparkle-stars':
      return wrapSvg(
        <>
          <path d="M50 10 L55 40 L85 45 L55 50 L50 80 L45 50 L15 45 L45 40 Z" fill={solidFill} {...extraStroke} />
          <circle cx="78" cy="22" r="4" fill={solidFill} {...extraStroke} />
          <circle cx="22" cy="75" r="3" fill={solidFill} {...extraStroke} />
        </>
      );
    case 'ribbon-banner':
      return wrapSvg(
        <path d="M10 30 L90 30 L82 50 L90 70 L10 70 L18 50 Z" fill={solidFill} fillOpacity={shapeFillOff ? 0 : 0.25} stroke={borderCol} strokeWidth={getW(2.5)} {...dashProps} />
      );
    case 'circle-ring':
      return wrapSvg(
        <>
          <circle cx="50" cy="50" r="42" fill="none" stroke={borderCol} strokeWidth={getW(2.5)} {...dashProps} />
          <circle cx="50" cy="50" r="36" fill="none" stroke={borderCol} strokeWidth="1" strokeDasharray="5 4" />
        </>
      );
    case 'diamond-frame':
      return wrapSvg(
        <polygon points="50,5 95,50 50,95 5,50" fill="none" stroke={borderCol} strokeWidth={getW(3)} {...dashProps} />
      );
    case 'leaf-branch':
      return wrapSvg(
        <>
          <path d="M15 80 Q50 50 85 20" fill="none" stroke={borderCol} strokeWidth={getW(2.5)} {...dashProps} />
          <ellipse cx="42" cy="44" rx="10" ry="5" transform="rotate(-35 42 44)" fill={solidFill} {...extraStroke} />
          <ellipse cx="62" cy="36" rx="10" ry="5" transform="rotate(25 62 36)" fill={solidFill} {...extraStroke} />
          <ellipse cx="58" cy="54" rx="10" ry="5" transform="rotate(-35 58 54)" fill={solidFill} {...extraStroke} />
        </>
      );
    case 'quote-marks':
      return wrapSvg(
        <text x="50" y="72" textAnchor="middle" fontSize="85" fontFamily="Georgia, serif" fill={solidFill} opacity="0.45" {...extraStroke}>“”</text>
      );
    case 'arch-window':
      return wrapSvg(
        <path d="M12 95 L12 45 A38 38 0 0 1 88 45 L88 95 Z" fill="none" stroke={borderCol} strokeWidth={getW(3)} {...dashProps} />
      );
    case 'underline-wave':
      return wrapSvg(
        <path d="M8 50 Q29 35 50 50 T92 50" fill="none" stroke={borderCol} strokeWidth={getW(3.5)} strokeLinecap="round" {...dashProps} />
      );
    case 'hexagon-badge':
      return wrapSvg(
        <polygon points="50,5 90,27 90,73 50,95 10,73 10,27" fill="none" stroke={borderCol} strokeWidth={getW(3)} {...dashProps} />
      );
    case 'broken-heart':
      return wrapSvg(
        <>
          <path d="M48 82 C20 60 10 40 22 25 C31 14 43 19 48 29 L44 45 L52 56 L48 82 Z" fill={solidFill} {...extraStroke} />
          <path d="M53 82 C81 60 91 40 79 25 C70 14 58 19 53 29 L49 45 L57 56 L53 82 Z" fill={solidFill} opacity="0.7" {...extraStroke} />
        </>
      );
    case 'cloud-mist':
      return wrapSvg(
        <path d="M25 68 H75 A16 16 0 0 0 73 36 A22 22 0 0 0 32 32 A18 18 0 0 0 25 68 Z" fill={solidFill} fillOpacity={shapeFillOff ? 0 : 0.25} stroke={borderCol} strokeWidth={getW(2)} {...dashProps} />
      );
    case 'pill-tag':
      return wrapSvg(
        <rect x="5" y="25" width="90" height="50" rx="25" fill={solidFill} fillOpacity={shapeFillOff ? 0 : 0.22} stroke={borderCol} strokeWidth={getW(2.5)} {...dashProps} />
      );
    case 'crown-minimal':
    default:
      return wrapSvg(
        <path d="M15 72 L22 32 L40 50 L50 24 L60 50 L78 32 L85 72 Z" fill="none" stroke={borderCol} strokeWidth={getW(3)} strokeLinejoin="round" {...dashProps} />
      );
  }
};

export const ObjectLayerContent = memo(function ObjectLayerContent({ layer }) {
  const isMedia = layer.type === 'image' || layer.type === 'sticker';
  const layerMood = isMedia
    ? resolveMoodFilter(layer.moodFilter)
    : { filterParts: [], tintCss: null, blendMode: 'normal' };

  const filters = [...layerMood.filterParts];
  if (layer.shadow) {
    filters.push(`drop-shadow(${layer.shadowX ?? 0}px ${layer.shadowY ?? 4}px ${layer.shadowBlur ?? 8}px ${layer.shadowColor || 'rgba(0,0,0,0.8)'})`);
  }
  if (layer.glowEnabled) {
    const gb = layer.glowBlur ?? 14;
    const gc = layer.glowColor || '#38bdf8';
    filters.push(`drop-shadow(0px 0px ${gb}px ${gc}) drop-shadow(0px 0px ${Math.round(gb * 0.45)}px ${gc})`);
  }
  if (layer.embossEnabled) {
    filters.push(`drop-shadow(-1px -1px 0px rgba(255,255,255,0.55)) drop-shadow(2px 2px 1px rgba(0,0,0,0.75))`);
  }
  if (layer.brightness !== undefined && layer.brightness !== 100) {
    filters.push(`brightness(${layer.brightness}%)`);
  }
  if (layer.contrast !== undefined && layer.contrast !== 100) {
    filters.push(`contrast(${layer.contrast}%)`);
  }
  if (layer.saturate !== undefined && layer.saturate !== 100) {
    filters.push(`saturate(${layer.saturate}%)`);
  }
  if (layer.hueRotate) {
    filters.push(`hue-rotate(${layer.hueRotate}deg)`);
  }
  if (layer.blur) {
    filters.push(`blur(${layer.blur}px)`);
  }

  const has3dObj =
    (layer.rotateX ?? 0) !== 0 ||
    (layer.rotateY ?? 0) !== 0 ||
    (layer.skewX ?? 0) !== 0 ||
    (layer.skewY ?? 0) !== 0 ||
    Boolean(layer.flipH) ||
    Boolean(layer.flipV);
  const transform3d = has3dObj
    ? [
        'perspective(420px)',
        `rotateX(${layer.rotateX ?? 0}deg)`,
        `rotateY(${layer.rotateY ?? 0}deg)`,
        `skew(${layer.skewX ?? 0}deg, ${layer.skewY ?? 0}deg)`,
        `scale(${layer.flipH ? -1 : 1}, ${layer.flipV ? -1 : 1})`
      ].join(' ')
    : undefined;

  const depthShadows = layer.text3dEnabled
    ? Array.from({ length: layer.depth3d ?? 5 }, (_, i) => (
        <div
          key={i}
          style={{
            position: 'absolute',
            inset: 0,
            transform: `translate(${(i + 1) * 1.2}px, ${(i + 1) * 1.2}px)`,
            opacity: 0.45,
            pointerEvents: 'none',
            zIndex: -1
          }}
        >
          {!isMedia && renderShapeSVG(
            layer.shapeId,
            layer.color3d || '#334155',
            layer.opacity ?? 0.85,
            null,
            0,
            layer.customShape,
            `${layer.id}_3d_${i}`,
            false,
            Boolean(layer.shapeFillOff)
          )}
        </div>
      ))
    : null;

  const colEnabled = Boolean(isMedia && layer.colorizeEnabled && layer.colorizeColor);
  const colIntensity = Math.max(0, Math.min(1, (layer.colorizeIntensity ?? 100) / 100));
  const hideBaseImg = colEnabled && colIntensity >= 0.99;
  const hasCustomH = Boolean(layer.height);

  const content = isMedia ? (
    <div
      style={{
        position: 'relative',
        width: '100%',
        height: hasCustomH ? '100%' : 'auto',
        opacity: layer.opacity ?? 1,
        borderRadius: layer.borderRadius ? `${layer.borderRadius}px` : 0,
        overflow: layer.borderRadius ? 'hidden' : 'visible',
        border: layer.strokeEnabled ? `${layer.strokeWidth ?? 2}px solid ${layer.strokeColor || '#ffffff'}` : 'none'
      }}
    >
      <img
        src={layer.src}
        alt=""
        draggable={false}
        style={{
          width: '100%',
          height: hasCustomH ? '100%' : 'auto',
          objectFit: hasCustomH ? 'fill' : undefined,
          opacity: hideBaseImg ? 0 : 1,
          display: 'block',
          pointerEvents: 'none'
        }}
      />
      {layerMood.tintCss && !hideBaseImg && (
        <div
          style={{
            position: 'absolute',
            inset: 0,
            backgroundColor: layerMood.tintCss,
            mixBlendMode: layerMood.blendMode,
            WebkitMaskImage: `url(${layer.src})`,
            maskImage: `url(${layer.src})`,
            WebkitMaskSize: '100% 100%',
            maskSize: '100% 100%',
            WebkitMaskRepeat: 'no-repeat',
            maskRepeat: 'no-repeat',
            pointerEvents: 'none'
          }}
        />
      )}
      {colEnabled && (
        <div
          style={{
            position: 'absolute',
            inset: 0,
            background: layer.colorizeColor,
            opacity: colIntensity,
            WebkitMaskImage: `url(${layer.src})`,
            maskImage: `url(${layer.src})`,
            WebkitMaskSize: '100% 100%',
            maskSize: '100% 100%',
            WebkitMaskRepeat: 'no-repeat',
            maskRepeat: 'no-repeat',
            pointerEvents: 'none'
          }}
        />
      )}
    </div>
  ) : layer.maskImageSrc ? (
    (() => {
      const maskId = `shm_${String(layer.id).replace(/[^a-zA-Z0-9_-]/g, '')}`;
      const mz = layer.maskZoom ?? 1;
      const mx = layer.maskX ?? 0;
      const my = layer.maskY ?? 0;
      const maskSvg = renderShapeSVG(
        layer.shapeId,
        '#ffffff',
        1,
        null,
        0,
        layer.customShape,
        `${layer.id}_m`,
        false,
        Boolean(layer.shapeFillOff)
      );
      return (
        <svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" viewBox="0 0 100 100" preserveAspectRatio="none" style={{ opacity: layer.opacity ?? 0.95, display: 'block', overflow: 'visible' }}>
          <defs>
            <mask id={maskId}>{maskSvg.props.children}</mask>
          </defs>
          <g mask={`url(#${maskId})`}>
            <image
              href={layer.maskImageSrc}
              x={50 + mx - (100 * mz) / 2}
              y={50 + my - (100 * mz) / 2}
              width={100 * mz}
              height={100 * mz}
              preserveAspectRatio="xMidYMid slice"
            />
          </g>
          {layer.strokeEnabled && (
            <g style={{ pointerEvents: 'none' }}>
              {renderShapeSVG(
                layer.shapeId,
                'transparent',
                1,
                layer.strokeColor || '#ffffff',
                layer.strokeWidth ?? 2,
                layer.customShape,
                `${layer.id}_ms`,
                Boolean(layer.strokeDash),
                true
              ).props.children}
            </g>
          )}
        </svg>
      );
    })()
  ) : (
    renderShapeSVG(
      layer.shapeId,
      layer.color,
      layer.opacity ?? 0.85,
      layer.strokeEnabled ? (layer.strokeColor || '#ffffff') : null,
      layer.strokeWidth ?? 2,
      layer.customShape,
      layer.id,
      Boolean(layer.strokeDash),
      Boolean(layer.shapeFillOff)
    )
  );

  return (
    <div style={{ position: 'relative', width: '100%', height: '100%', transform: transform3d, filter: filters.join(' ') || 'none' }}>
      {depthShadows}
      {content}
      {layer.shadow3dEnabled && (
        <div
          style={{
            position: 'absolute',
            left: '15%',
            right: '15%',
            bottom: `-${layer.shadow3dY ?? 16}px`,
            height: 10,
            borderRadius: '50%',
            background: 'rgba(0,0,0,0.8)',
            opacity: (layer.shadow3dOpacity ?? 50) / 100,
            filter: `blur(${layer.shadow3dBlur ?? 7}px)`,
            pointerEvents: 'none'
          }}
        />
      )}
      {layer.reflectionEnabled && (
        <div
          style={{
            position: 'absolute',
            top: `calc(100% + ${layer.reflectionOffset ?? 4}px)`,
            left: 0,
            right: 0,
            height: '100%',
            transform: 'scaleY(-1)',
            opacity: (layer.reflectionOpacity ?? 40) / 100,
            maskImage: 'linear-gradient(to top, rgba(0,0,0,0.85), transparent 80%)',
            WebkitMaskImage: 'linear-gradient(to top, rgba(0,0,0,0.85), transparent 80%)',
            pointerEvents: 'none'
          }}
        >
          {content}
        </div>
      )}
    </div>
  );
});

const BRUSH_COLORS = ['#f8fafc', '#fda4af', '#f43f5e', '#fde047', '#38bdf8', '#86efac', '#0f172a'];
const EMPTY_GUIDES = { vLines: [], hLines: [], spacing: [] };

const zoomToSlider = (z) => Math.log10(Math.max(1, Math.min(100, z))) * 50;
const sliderToZoom = (s) => Math.pow(10, Math.max(0, Math.min(100, s)) / 50);
const formatZoomLabel = (z) => (z < 10 ? `${Number(z.toFixed(1))}x` : `${Math.round(z)}x`);

const CanvasArea = memo(function CanvasArea({
  canvasRef,
  canvasSize,
  bgConfig,
  layers,
  selectedId,
  setSelectedId,
  updateLayer,
  onBatchUpdateLayers,
  groupIds = [],
  onExitGroupMove,
  onDoubleClickText,
  gridOn,
  magnetOn,
  drawMode,
  onFinishDrawing,
  onCancelDrawing,
  watermark,
  zoomMode,
  onExitZoomMode,
  zoom,
  setZoom,
  pan,
  setPan
}) {
  const workspaceRef = useRef(null);
  const dragInfo = useRef(null);
  const pendingMoveRef = useRef(null);
  const rafIdRef = useRef(null);
  const lastSnapKeyRef = useRef('');
  const [guides, setGuides] = useState(EMPTY_GUIDES);
  const [hud, setHud] = useState(null);
  const [avail, setAvail] = useState({ w: 340, h: 340 });

  const isGroupMode = !zoomMode && !drawMode && Array.isArray(groupIds) && groupIds.length >= 2;
  const groupSet = useMemo(() => new Set(groupIds || []), [groupIds]);

  const wsPointers = useRef(new Map());
  const wsGesture = useRef({
    mode: null,
    startX: 0,
    startY: 0,
    origPanX: 0,
    origPanY: 0,
    dist0: 1,
    midX0: 0,
    midY0: 0,
    origZoom: 1
  });

  useEffect(() => {
    if (!zoomMode) {
      wsPointers.current.clear();
      wsGesture.current.mode = null;
    } else {
      dragInfo.current = null;
      isDrawingRef.current = false;
      setGuides(EMPTY_GUIDES);
      setHud(null);
    }
  }, [zoomMode]);

  useEffect(() => {
    const el = workspaceRef.current;
    if (!el) return;
    const measure = () => {
      const r = el.getBoundingClientRect();
      setAvail({ w: Math.max(200, r.width - 12), h: Math.max(200, r.height - 12) });
    };
    measure();
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(measure);
      ro.observe(el);
      return () => ro.disconnect();
    }
  }, []);

  const ratio = (canvasSize?.width || 1080) / (canvasSize?.height || 1080);
  let boxW = avail.w;
  let boxH = Math.round(boxW / ratio);
  if (boxH > avail.h) {
    boxH = avail.h;
    boxW = Math.round(boxH * ratio);
  }
  const drawW = boxW * 2;
  const drawH = boxH * 2;

  const patternStyle = useMemo(
    () => (!bgConfig.transparent ? getPatternCssStyle(bgConfig.pattern) : null),
    [bgConfig.transparent, bgConfig.pattern]
  );
  const bgMood = useMemo(
    () => (!bgConfig.transparent ? resolveMoodFilter(bgConfig.moodFilter) : { filterParts: [], tintCss: null, blendMode: 'normal' }),
    [bgConfig.transparent, bgConfig.moodFilter]
  );
  const bgFilterParts = useMemo(() => {
    const parts = [...bgMood.filterParts];
    if (bgConfig.brightness !== undefined && bgConfig.brightness !== 100) parts.push(`brightness(${bgConfig.brightness}%)`);
    if (bgConfig.contrast !== undefined && bgConfig.contrast !== 100) parts.push(`contrast(${bgConfig.contrast}%)`);
    return parts;
  }, [bgMood, bgConfig.brightness, bgConfig.contrast]);
  const showChecker = useMemo(
    () => bgConfig.transparent || (!bgConfig.useImage && hasBgTransparency(bgConfig.gradient)),
    [bgConfig.transparent, bgConfig.useImage, bgConfig.gradient]
  );

  const clampPan = (nx, ny, z = zoom) => {
    if (z <= 1.01) return { x: 0, y: 0 };
    const maxX = (boxW * z) / 2;
    const maxY = (boxH * z) / 2;
    return {
      x: Math.max(-maxX, Math.min(maxX, nx)),
      y: Math.max(-maxY, Math.min(maxY, ny))
    };
  };

  const applyZoom = (rawZoom) => {
    const z = rawZoom <= 1.02 ? 1 : Number(Math.max(1, Math.min(100, rawZoom)).toFixed(2));
    setZoom(z);
    setPan((prev) => (z === 1 ? { x: 0, y: 0 } : clampPan(prev.x, prev.y, z)));
  };

  const startPinchFromPointers = () => {
    if (!workspaceRef.current || wsPointers.current.size < 2) return;
    const wsRect = workspaceRef.current.getBoundingClientRect();
    const cx = wsRect.left + wsRect.width / 2;
    const cy = wsRect.top + wsRect.height / 2;
    const [p1, p2] = Array.from(wsPointers.current.values());
    const dist0 = Math.hypot(p2.x - p1.x, p2.y - p1.y) || 1;
    wsGesture.current = {
      mode: 'pinch',
      dist0,
      midX0: (p1.x + p2.x) / 2 - cx,
      midY0: (p1.y + p2.y) / 2 - cy,
      origZoom: zoom,
      origPanX: pan.x,
      origPanY: pan.y
    };
  };

  const handleWsPointerDown = (e) => {
    if (!zoomMode) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    wsPointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (wsPointers.current.size === 2) {
      startPinchFromPointers();
    } else if (wsPointers.current.size === 1) {
      wsGesture.current = {
        mode: 'pan',
        startX: e.clientX,
        startY: e.clientY,
        origPanX: pan.x,
        origPanY: pan.y
      };
    }
  };

  const handleWsPointerMove = (e) => {
    if (!zoomMode || !wsPointers.current.has(e.pointerId)) return;
    wsPointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (wsPointers.current.size >= 2 && wsGesture.current.mode === 'pinch') {
      const g = wsGesture.current;
      const wsRect = workspaceRef.current.getBoundingClientRect();
      const cx = wsRect.left + wsRect.width / 2;
      const cy = wsRect.top + wsRect.height / 2;
      const [p1, p2] = Array.from(wsPointers.current.values());
      const dist1 = Math.hypot(p2.x - p1.x, p2.y - p1.y);
      const rawZ = g.origZoom * (dist1 / g.dist0);
      const nextZ = rawZ <= 1.02 ? 1 : Number(Math.max(1, Math.min(100, rawZ)).toFixed(2));
      const midX1 = (p1.x + p2.x) / 2 - cx;
      const midY1 = (p1.y + p2.y) / 2 - cy;
      const rawPanX = midX1 - ((g.midX0 - g.origPanX) / g.origZoom) * nextZ;
      const rawPanY = midY1 - ((g.midY0 - g.origPanY) / g.origZoom) * nextZ;
      setZoom(nextZ);
      setPan(nextZ === 1 ? { x: 0, y: 0 } : clampPan(rawPanX, rawPanY, nextZ));
    } else if (wsPointers.current.size === 1 && wsGesture.current.mode === 'pan') {
      const g = wsGesture.current;
      const dx = e.clientX - g.startX;
      const dy = e.clientY - g.startY;
      setPan(clampPan(g.origPanX + dx, g.origPanY + dy, zoom));
    }
  };

  const handleWsPointerUp = (e) => {
    if (!zoomMode) return;
    wsPointers.current.delete(e.pointerId);
    if (wsPointers.current.size === 1) {
      const [rem] = Array.from(wsPointers.current.values());
      wsGesture.current = {
        mode: 'pan',
        startX: rem.x,
        startY: rem.y,
        origPanX: pan.x,
        origPanY: pan.y
      };
    } else if (wsPointers.current.size === 0) {
      wsGesture.current.mode = null;
    }
  };

  const drawCanvasRef = useRef(null);
  const isDrawingRef = useRef(false);
  const [drawColor, setDrawColor] = useState('#f8fafc');
  const [drawSize, setDrawSize] = useState(6);

  useEffect(() => {
    if (drawMode && drawCanvasRef.current) {
      drawCanvasRef.current.getContext('2d').clearRect(0, 0, drawW, drawH);
    }
  }, [drawMode, drawW, drawH]);

  const getDrawCoords = (e) => {
    const rect = drawCanvasRef.current.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * drawW,
      y: ((e.clientY - rect.top) / rect.height) * drawH
    };
  };

  const handleDrawDown = (e) => {
    if (zoomMode) return;
    e.stopPropagation();
    const ctx = drawCanvasRef.current.getContext('2d');
    const { x, y } = getDrawCoords(e);
    isDrawingRef.current = true;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.strokeStyle = drawColor;
    ctx.lineWidth = drawSize * 2;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.lineTo(x + 0.1, y + 0.1);
    ctx.stroke();
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handleDrawMove = (e) => {
    if (zoomMode || !isDrawingRef.current) return;
    const ctx = drawCanvasRef.current.getContext('2d');
    const { x, y } = getDrawCoords(e);
    ctx.lineTo(x, y);
    ctx.stroke();
  };

  const handleDrawUp = () => { isDrawingRef.current = false; };
  const handleClearDraw = () => { if (drawCanvasRef.current) drawCanvasRef.current.getContext('2d').clearRect(0, 0, drawW, drawH); };

  const handleSaveDraw = () => {
    const c = drawCanvasRef.current;
    if (!c) return onCancelDrawing?.();
    const ctx = c.getContext('2d');
    const { data, width, height } = ctx.getImageData(0, 0, c.width, c.height);

    let minX = width, minY = height, maxX = -1, maxY = -1;
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        if (data[(y * width + x) * 4 + 3] > 0) {
          if (x < minX) minX = x;
          if (y < minY) minY = y;
          if (x > maxX) maxX = x;
          if (y > maxY) maxY = y;
        }
      }
    }
    if (maxX < minX || maxY < minY) return onCancelDrawing?.();

    const pad = 12;
    minX = Math.max(0, minX - pad);
    minY = Math.max(0, minY - pad);
    maxX = Math.min(width - 1, maxX + pad);
    maxY = Math.min(height - 1, maxY + pad);

    const cropW = maxX - minX + 1;
    const cropH = maxY - minY + 1;
    const out = document.createElement('canvas');
    out.width = cropW;
    out.height = cropH;
    out.getContext('2d').drawImage(c, minX, minY, cropW, cropH, 0, 0, cropW, cropH);

    onFinishDrawing?.({
      src: out.toDataURL('image/png'),
      x: ((minX + cropW / 2) / width) * 100,
      y: ((minY + cropH / 2) / height) * 100,
      width: Math.max(40, Math.round(cropW / 2))
    });
  };

  const startGroupDrag = (e) => {
    if (!isGroupMode || !canvasRef.current) return;
    e.stopPropagation();
    const rect = canvasRef.current.getBoundingClientRect();
    const targets = layers.filter((l) => groupSet.has(l.id) && !l.locked);
    if (!targets.length) return;
    const origPositions = targets.map((l) => ({ id: l.id, x: l.x, y: l.y }));
    const xs = origPositions.map((p) => p.x);
    const ys = origPositions.map((p) => p.y);
    dragInfo.current = {
      mode: 'group-move',
      startX: e.clientX,
      startY: e.clientY,
      rect,
      origPositions,
      origCenterX: (Math.min(...xs) + Math.max(...xs)) / 2,
      origCenterY: (Math.min(...ys) + Math.max(...ys)) / 2
    };
    lastSnapKeyRef.current = '';
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerDown = (e, layer, mode = 'move') => {
    if (zoomMode || drawMode) return;
    if (isGroupMode) {
      startGroupDrag(e);
      return;
    }
    if (layer.locked) return;
    e.stopPropagation();
    setSelectedId(layer.id);
    const rect = canvasRef.current.getBoundingClientRect();
    const layerEl = mode === 'move' ? e.currentTarget : e.currentTarget.parentElement;
    const domW = layerEl?.offsetWidth || layer.width || 110;
    const domH = layer.type === 'shape'
      ? (layer.height || layer.width || 110)
      : (layer.height || layerEl?.offsetHeight || 60);

    const isText = layer.type === 'text';
    const isCurvedText = isText && Math.abs(layer.curve ?? 0) > 1;
    const naturalMaxW = isText && !isCurvedText ? getTextNaturalMaxWidth(layer, boxW) : Math.round(boxW * 1.5);
    const startW = isText && !isCurvedText
      ? Math.min(naturalMaxW, layer.width || domW)
      : (layer.width || domW);

    dragInfo.current = {
      id: layer.id,
      type: layer.type,
      isCurvedText,
      naturalMaxW,
      mode,
      startX: e.clientX,
      startY: e.clientY,
      origX: layer.x,
      origY: layer.y,
      origW: startW,
      hasManualWidth: Boolean(layer.width),
      hasManualHeight: Boolean(layer.height),
      origH: domH,
      origFontSize: layer.fontSize || 22,
      origRot: layer.rotation || 0,
      origZoom: zoom,
      rect,
      draggedSizePct: { w: (domW / boxW) * 100, h: (domH / boxH) * 100 },
      otherTargets: mode === 'move'
        ? collectOtherLayerTargets(layers, layer.id, canvasRef.current, boxW, boxH)
        : []
    };
    lastSnapKeyRef.current = '';
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  useEffect(() => () => {
    if (rafIdRef.current !== null) cancelAnimationFrame(rafIdRef.current);
  }, []);

  const processDragMove = (clientX, clientY) => {
    const d = dragInfo.current;
    if (!d || zoomMode) return;
    const dx = clientX - d.startX;
    const dy = clientY - d.startY;

    if (d.mode === 'group-move') {
      let dxPct = (dx / d.rect.width) * 100;
      let dyPct = (dy / d.rect.height) * 100;
      const vLines = [];
      const hLines = [];

      if (magnetOn) {
        if (Math.abs(d.origCenterX + dxPct - 50) <= 1.8) {
          dxPct = 50 - d.origCenterX;
          vLines.push({ pos: 50, kind: 'center' });
        }
        if (Math.abs(d.origCenterY + dyPct - 50) <= 1.8) {
          dyPct = 50 - d.origCenterY;
          hLines.push({ pos: 50, kind: 'center' });
        }
      }

      const snapKey = `${vLines.length}:${hLines.length}`;
      if (magnetOn && (vLines.length || hLines.length) && snapKey !== lastSnapKeyRef.current) {
        triggerHapticTick();
      }
      lastSnapKeyRef.current = snapKey;

      const updates = {};
      for (const p of d.origPositions) {
        updates[p.id] = {
          x: Number(Math.max(2, Math.min(98, p.x + dxPct)).toFixed(2)),
          y: Number(Math.max(2, Math.min(98, p.y + dyPct)).toFixed(2))
        };
      }
      setGuides({ vLines, hLines, spacing: [] });
      setHud({
        type: 'move',
        x: Math.round(d.origCenterX + dxPct),
        y: Math.round(d.origCenterY + dyPct),
        snapped: vLines.length > 0 || hLines.length > 0,
        matched: vLines.length > 0 || hLines.length > 0
      });
      onBatchUpdateLayers?.(updates);
      return;
    }

    if (d.mode === 'move') {
      const rawX = Math.max(2, Math.min(98, d.origX + (dx / d.rect.width) * 100));
      const rawY = Math.max(2, Math.min(98, d.origY + (dy / d.rect.height) * 100));
      const res = computeMoveGuides({
        rawX,
        rawY,
        draggedSizePct: d.draggedSizePct,
        otherTargets: d.otherTargets,
        magnetOn
      });

      if (magnetOn && res.snapKey && res.snapKey !== lastSnapKeyRef.current) {
        triggerHapticTick();
      }
      lastSnapKeyRef.current = res.snapKey;

      setGuides({ vLines: res.vLines, hLines: res.hLines, spacing: res.spacing });
      setHud({
        type: 'move',
        x: Math.round(res.x),
        y: Math.round(res.y),
        snapped: res.snapped,
        matched: res.vLines.length > 0 || res.hLines.length > 0 || res.spacing.length > 0
      });
      updateLayer(d.id, { x: res.x, y: res.y });
    } else if (d.mode === 'scale') {
      const rad = ((d.origRot || 0) * Math.PI) / 180;
      const z = d.origZoom || 1;
      const localDx = (dx * Math.cos(rad) + dy * Math.sin(rad)) / z;
      const localDy = (-dx * Math.sin(rad) + dy * Math.cos(rad)) / z;
      const rawFactor =
        1 +
        (localDx / Math.max(16, d.origW / 2) + localDy / Math.max(16, d.origH / 2)) / 2;
      const maxDim = Math.round(Math.max(boxW, boxH) * 1.6);

      if (d.type === 'text') {
        const minF = Math.max(10 / d.origFontSize, 40 / d.origW);
        const maxF = Math.min(120 / d.origFontSize, maxDim / d.origW);
        const f = Math.max(minF, Math.min(maxF, rawFactor));
        const nextSize = Math.round(d.origFontSize * f);
        if (d.hasManualWidth) {
          const nextW = Math.round(d.origW * f);
          updateLayer(d.id, { fontSize: nextSize, width: nextW });
          setHud({ type: 'scale', text: `Font: ${nextSize}px • W: ${nextW}px` });
        } else {
          updateLayer(d.id, { fontSize: nextSize });
          setHud({ type: 'scale', text: `Font: ${nextSize}px` });
        }
      } else if (d.type === 'shape') {
        const minF = Math.max(20 / d.origW, 20 / d.origH);
        const maxF = Math.min(maxDim / d.origW, maxDim / d.origH);
        const f = Math.max(minF, Math.min(maxF, rawFactor));
        const nextW = Math.round(d.origW * f);
        const nextH = Math.round(d.origH * f);
        updateLayer(d.id, { width: nextW, height: nextH });
        setHud({ type: 'scale', text: `${nextW} x ${nextH}` });
      } else {
        const minF = 24 / d.origW;
        const maxF = maxDim / Math.max(d.origW, d.origH);
        const f = Math.max(minF, Math.min(maxF, rawFactor));
        const nextW = Math.round(d.origW * f);
        if (d.hasManualHeight) {
          const nextH = Math.max(20, Math.round(d.origH * f));
          updateLayer(d.id, { width: nextW, height: nextH });
          setHud({ type: 'scale', text: `${nextW} x ${nextH}` });
        } else {
          updateLayer(d.id, { width: nextW });
          setHud({ type: 'scale', text: `W: ${nextW}px` });
        }
      }
    } else if (d.mode === 'width-r' || d.mode === 'width-l') {
      const rad = ((d.origRot || 0) * Math.PI) / 180;
      const proj = dx * Math.cos(rad) + dy * Math.sin(rad);
      const delta = (d.mode === 'width-r' ? proj * 2 : -proj * 2) / (d.origZoom || 1);

      if (d.type === 'text' && !d.isCurvedText) {
        const maxAllowed = Math.min(Math.round(boxW * 1.5), d.naturalMaxW);
        const rawW = Math.max(28, Math.round(d.origW + delta));
        if (rawW >= maxAllowed - 1) {
          updateLayer(d.id, { width: null });
          setHud({ type: 'size', text: 'Auto-fit' });
        } else {
          updateLayer(d.id, { width: rawW });
          setHud({ type: 'size', text: `Wrap: ${rawW}px` });
        }
      } else {
        const nextW = Math.max(20, Math.min(Math.round(boxW * 1.5), Math.round(d.origW + delta)));
        updateLayer(d.id, { width: nextW });
        setHud({ type: 'size', text: `W: ${nextW}px` });
      }
    } else if (d.mode === 'height-t' || d.mode === 'height-b') {
      const rad = ((d.origRot || 0) * Math.PI) / 180;
      const projY = -dx * Math.sin(rad) + dy * Math.cos(rad);
      const deltaH = (d.mode === 'height-b' ? projY * 2 : -projY * 2) / (d.origZoom || 1);
      const nextH = Math.max(20, Math.min(Math.round(boxH * 1.5), Math.round(d.origH + deltaH)));
      updateLayer(d.id, { height: nextH });
      setHud({ type: 'size', text: `H: ${nextH}px` });
    } else if (d.mode === 'rotate') {
      const layer = layers.find((l) => l.id === d.id);
      if (!layer) return;
      const cx = d.rect.left + (layer.x / 100) * d.rect.width;
      const cy = d.rect.top + (layer.y / 100) * d.rect.height;
      let rawAngle = Math.atan2(clientY - cy, clientX - cx) * (180 / Math.PI) - 90;
      rawAngle = ((rawAngle + 180) % 360 + 360) % 360 - 180;

      const rotRes = computeRotateSnap(rawAngle, magnetOn);
      const rotKey = rotRes.nearKey !== null ? `rot:${rotRes.nearKey}` : '';
      if (magnetOn && rotKey && rotKey !== lastSnapKeyRef.current) {
        triggerHapticTick();
      }
      lastSnapKeyRef.current = rotKey;

      updateLayer(d.id, { rotation: rotRes.angle });
      setHud({ type: 'rotate', angle: rotRes.angle, nearKey: rotRes.nearKey });
    }
  };

  const handlePointerMove = (e) => {
    if (!dragInfo.current || zoomMode) return;
    pendingMoveRef.current = { clientX: e.clientX, clientY: e.clientY };
    if (rafIdRef.current !== null) return;
    rafIdRef.current = requestAnimationFrame(() => {
      rafIdRef.current = null;
      const pt = pendingMoveRef.current;
      if (pt) processDragMove(pt.clientX, pt.clientY);
    });
  };

  const handlePointerUp = () => {
    if (rafIdRef.current !== null) {
      cancelAnimationFrame(rafIdRef.current);
      rafIdRef.current = null;
    }
    if (pendingMoveRef.current && dragInfo.current) {
      processDragMove(pendingMoveRef.current.clientX, pendingMoveRef.current.clientY);
    }
    pendingMoveRef.current = null;
    dragInfo.current = null;
    lastSnapKeyRef.current = '';
    setGuides(EMPTY_GUIDES);
    setHud(null);
  };

  const hasZoom = zoom > 1 || pan.x !== 0 || pan.y !== 0;

  return (
    <main
      ref={workspaceRef}
      className="canvas-workspace"
      style={{ cursor: zoomMode ? 'grab' : undefined }}
      onPointerDown={handleWsPointerDown}
      onPointerMove={handleWsPointerMove}
      onPointerUp={handleWsPointerUp}
      onPointerCancel={handleWsPointerUp}
      onWheel={(e) => {
        if (!zoomMode) return;
        const factor = e.deltaY < 0 ? 1.18 : 1 / 1.18;
        applyZoom(zoom * factor);
      }}
      onClick={() => {
        if (!zoomMode && !drawMode && !isGroupMode) setSelectedId(null);
      }}
    >
      <CanvasSmartHud hud={hud} magnetOn={magnetOn} />

      {isGroupMode && (
        <div
          className="canvas-zoom-hud"
          onClick={(e) => e.stopPropagation()}
          onPointerDown={(e) => e.stopPropagation()}
        >
          <div className="canvas-zoom-bar" style={{ width: 'auto', padding: '5px 10px', gap: 10 }}>
            <Move size={13} color="#38bdf8" />
            <span style={{ fontSize: 11, fontWeight: 700, color: '#e2e8f0' }}>
              Group ({groupIds.length}) - Drag to Move
            </span>
            <button
              type="button"
              className="canvas-zoom-btn"
              style={{ background: '#0284c7', borderColor: '#38bdf8', width: 'auto', borderRadius: 999, padding: '0 9px', gap: 4, fontSize: 11, fontWeight: 700 }}
              onClick={onExitGroupMove}
            >
              <Check size={12} /> Done
            </button>
          </div>
        </div>
      )}

      {zoomMode && (
        <div
          className="canvas-zoom-hud"
          onClick={(e) => e.stopPropagation()}
          onPointerDown={(e) => e.stopPropagation()}
        >
          <div className="canvas-zoom-bar">
            <button
              className="canvas-zoom-btn"
              onClick={() => applyZoom(sliderToZoom(zoomToSlider(zoom) - 8))}
              title="Zoom Out"
            >
              <Minus size={13} />
            </button>
            <input
              type="range"
              min="0"
              max="100"
              step="0.5"
              value={zoomToSlider(zoom)}
              onChange={(e) => applyZoom(sliderToZoom(Number(e.target.value)))}
            />
            <button
              className="canvas-zoom-btn"
              onClick={() => applyZoom(sliderToZoom(zoomToSlider(zoom) + 8))}
              title="Zoom In"
            >
              <Plus size={13} />
            </button>
            <span className="canvas-zoom-label">{formatZoomLabel(zoom)}</span>
            <button
              className="canvas-zoom-btn"
              style={{ background: '#0284c7', borderColor: '#38bdf8' }}
              onClick={onExitZoomMode}
              title="Done"
            >
              <Check size={13} />
            </button>
            <button
              className="canvas-zoom-btn"
              style={{ opacity: hasZoom ? 1 : 0.4 }}
              disabled={!hasZoom}
              onClick={() => {
                setZoom(1);
                setPan({ x: 0, y: 0 });
              }}
              title="Reset"
            >
              <RotateCcw size={12} />
            </button>
          </div>
        </div>
      )}

      <div
        ref={canvasRef}
        className={`canvas-box ${showChecker ? 'canvas-transparent-bg' : ''}`}
        style={{
          width: `${boxW}px`,
          height: `${boxH}px`,
          transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
          transition: wsGesture.current.mode ? 'none' : 'transform 0.08s ease-out',
          pointerEvents: zoomMode ? 'none' : undefined
        }}
        onPointerDown={(e) => {
          if (isGroupMode) startGroupDrag(e);
        }}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
      >
        {!bgConfig.transparent && (
          <div
            style={{
              position: 'absolute',
              inset: 0,
              background: bgConfig.gradient,
              filter: bgFilterParts.length ? bgFilterParts.join(' ') : 'none',
              pointerEvents: 'none'
            }}
          >
            {bgConfig.useImage && (
              <img
                src={bgConfig.imageSrc}
                alt="Background"
                className="canvas-bg-img"
                style={{
                  opacity: bgConfig.imageOpacity ?? 0.65,
                  filter: `blur(${bgConfig.blur ?? 0}px)`
                }}
              />
            )}
            {patternStyle && <div className="canvas-overlay" style={patternStyle} />}
          </div>
        )}

        {bgMood.tintCss && (
          <div
            className="canvas-overlay"
            style={{ backgroundColor: bgMood.tintCss, mixBlendMode: bgMood.blendMode }}
          />
        )}

        {!bgConfig.transparent && bgConfig.overlayGradient !== 'none' && (
          <div
            className="canvas-overlay"
            style={{ background: bgConfig.overlayGradient || 'radial-gradient(circle, transparent 40%, rgba(0,0,0,0.65) 100%)' }}
          />
        )}

        {gridOn && <div className="grid-lines" />}
        <CanvasSmartGuides guides={guides} />

        {layers.map((layer, index) => {
          if (layer.visible === false) return null;
          const isGrouped = isGroupMode && groupSet.has(layer.id);
          const isSelected = !drawMode && !isGroupMode && layer.id === selectedId;
          const isCurvedText = layer.type === 'text' && Math.abs(layer.curve ?? 0) > 1;
          const layerHeightStyle =
            layer.type === 'shape'
              ? `${layer.height || layer.width}px`
              : layer.type !== 'text' && layer.height
              ? `${layer.height}px`
              : 'auto';

          return (
            <div
              key={layer.id}
              data-layer-id={layer.id}
              className={`layer-item ${isSelected ? 'layer-selected' : ''}`}
              onClick={(e) => {
                if (!zoomMode) e.stopPropagation();
              }}
              onPointerDown={(e) => handlePointerDown(e, layer, 'move')}
              onDoubleClick={(e) => {
                if (zoomMode || isGroupMode) return;
                e.stopPropagation();
                if (!layer.locked && layer.type === 'text') onDoubleClickText(layer);
              }}
              style={{
                left: `${layer.x}%`,
                top: `${layer.y}%`,
                width: layer.type === 'text'
                  ? (isCurvedText && layer.width ? `${layer.width}px` : 'max-content')
                  : `${layer.width}px`,
                height: layerHeightStyle,
                transform: `translate(-50%, -50%) rotate(${layer.rotation || 0}deg)`,
                outline: isGrouped ? '1.5px dashed #38bdf8' : undefined,
                mixBlendMode: layer.blendMode || 'normal',
                zIndex: index + 1
              }}
            >
              {layer.type === 'text' ? (
                <TextLayerContent layer={layer} canvasBoxW={boxW} />
              ) : (
                <ObjectLayerContent layer={layer} />
              )}

              {isSelected && (
                <>
                  <div
                    className="handle-width-l"
                    onPointerDown={(e) => handlePointerDown(e, layer, 'width-l')}
                    onDoubleClick={(e) => {
                      e.stopPropagation();
                      if (layer.type === 'text') updateLayer(layer.id, { width: null });
                    }}
                  />
                  <div
                    className="handle-width-r"
                    onPointerDown={(e) => handlePointerDown(e, layer, 'width-r')}
                    onDoubleClick={(e) => {
                      e.stopPropagation();
                      if (layer.type === 'text') updateLayer(layer.id, { width: null });
                    }}
                  />
                  {layer.type !== 'text' && (
                    <>
                      <div
                        className="handle-height-t"
                        onPointerDown={(e) => handlePointerDown(e, layer, 'height-t')}
                      />
                      <div
                        className="handle-height-b"
                        onPointerDown={(e) => handlePointerDown(e, layer, 'height-b')}
                      />
                    </>
                  )}
                  <div
                    className="handle-scale-br"
                    title="Resize"
                    onPointerDown={(e) => handlePointerDown(e, layer, 'scale')}
                  >
                    <ArrowDownRight size={11} />
                  </div>
                  <div className="handle-rotate" onPointerDown={(e) => handlePointerDown(e, layer, 'rotate')}>
                    <RotateCw size={10} />
                  </div>
                </>
              )}
            </div>
          );
        })}

        <WatermarkOverlay wm={watermark} boxW={boxW} />

        {drawMode && (
          <canvas
            ref={drawCanvasRef}
            width={drawW}
            height={drawH}
            className="draw-canvas-overlay"
            onPointerDown={handleDrawDown}
            onPointerMove={handleDrawMove}
            onPointerUp={handleDrawUp}
            onPointerCancel={handleDrawUp}
          />
        )}
      </div>

      {drawMode && !zoomMode && (
        <div
          className="draw-toolbar"
          onClick={(e) => e.stopPropagation()}
          onPointerDown={(e) => e.stopPropagation()}
        >
          <div className="draw-colors">
            {BRUSH_COLORS.map((c) => (
              <button
                key={c}
                onClick={() => setDrawColor(c)}
                style={{
                  width: 20,
                  height: 20,
                  borderRadius: '50%',
                  background: c,
                  border: drawColor === c ? '2px solid #38bdf8' : '1px solid rgba(255,255,255,0.25)',
                  cursor: 'pointer'
                }}
              />
            ))}
          </div>
          <div className="draw-actions">
            <input type="range" min="2" max="20" value={drawSize} onChange={(e) => setDrawSize(Number(e.target.value))} style={{ flex: 1, minWidth: 0, accentColor: '#38bdf8' }} />
            <button className="draw-btn" onClick={handleClearDraw} title="Clear"><Eraser size={14} /></button>
            <button className="draw-btn cancel" onClick={onCancelDrawing} title="Cancel"><X size={14} /></button>
            <button className="draw-btn done" onClick={handleSaveDraw} title="Save"><Check size={14} /> Save</button>
          </div>
        </div>
      )}
    </main>
  );
});

export default CanvasArea;
