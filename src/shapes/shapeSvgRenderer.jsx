import React from 'react';
import { parseGradientCss, splitSvgStopColor } from '../color/colorPalette';

function buildSvgGradientDef(gid, color, useObjectBox = false) {
  const parsedGrad =
    typeof color === 'string' && (color.includes('linear-gradient') || color.includes('radial-gradient'))
      ? parseGradientCss(color)
      : null;
  if (!parsedGrad) return null;

  if (parsedGrad.type === 'radial') {
    const cx = useObjectBox ? ((parsedGrad.cx ?? 50) / 100) : (parsedGrad.cx ?? 50);
    const cy = useObjectBox ? ((parsedGrad.cy ?? 50) / 100) : (parsedGrad.cy ?? 50);
    return (
      <radialGradient
        key={gid}
        id={gid}
        gradientUnits={useObjectBox ? 'objectBoundingBox' : 'userSpaceOnUse'}
        cx={cx}
        cy={cy}
        r={useObjectBox ? 0.65 : 65}
      >
        {parsedGrad.stops.map((st, idx) => {
          const s = splitSvgStopColor(st.color);
          return (
            <stop
              key={idx}
              offset={`${Math.max(0, Math.min(100, st.pos))}%`}
              stopColor={s.color}
              stopOpacity={s.opacity}
            />
          );
        })}
      </radialGradient>
    );
  }

  const rad = (((parsedGrad.angle ?? 135) - 90) * Math.PI) / 180;
  const half = useObjectBox ? 0.5 : 50;
  const dx = Math.cos(rad) * half;
  const dy = Math.sin(rad) * half;

  return (
    <linearGradient
      key={gid}
      id={gid}
      gradientUnits={useObjectBox ? 'objectBoundingBox' : 'userSpaceOnUse'}
      x1={Number((half - dx).toFixed(3))}
      y1={Number((half - dy).toFixed(3))}
      x2={Number((half + dx).toFixed(3))}
      y2={Number((half + dy).toFixed(3))}
    >
      {parsedGrad.stops.map((st, idx) => {
        const s = splitSvgStopColor(st.color);
        return (
          <stop
            key={idx}
            offset={`${Math.max(0, Math.min(100, st.pos))}%`}
            stopColor={s.color}
            stopOpacity={s.opacity}
          />
        );
      })}
    </linearGradient>
  );
}

function makeGid(color, uidSeed, suffix = '') {
  if (uidSeed) {
    return `shg_${String(uidSeed).replace(/[^a-zA-Z0-9_-]/g, '')}${suffix}`;
  }
  let h = 0;
  const str = `${color || ''}${suffix}`;
  for (let i = 0; i < str.length; i++) {
    h = ((h << 5) - h + str.charCodeAt(i)) | 0;
  }
  return `shg_${Math.abs(h).toString(36)}${suffix}`;
}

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

  if (shapeId === 'custom' && Array.isArray(customShape?.layers) && customShape.layers.length > 0) {
    const defs = [];
    const paths = customShape.layers.map((ly, idx) => {
      const lyFill = ly.fill || color || '#e2e8f0';
      const gid = makeGid(lyFill, uidSeed, `_l${idx}`);
      const gradDef = buildSvgGradientDef(gid, lyFill, true);
      if (gradDef) defs.push(gradDef);

      const resolvedFill = gradDef ? `url(#${gid})` : lyFill;
      const fillOp = shapeFillOff ? 0 : (ly.fillOpacity ?? 1);
      const fillAttr = fillOp <= 0 ? 'none' : resolvedFill;
      const hasExtStroke = Boolean(strokeColor && strokeWidth > 0);
      const ownStrokeW = ly.strokeWidth || 0;
      const useOutline = hasExtStroke || ownStrokeW > 0 || shapeFillOff;
      const borderCol = hasExtStroke ? strokeColor : ownStrokeW > 0 ? (ly.stroke || '#ffffff') : useOutline ? resolvedFill : 'none';
      const borderW = hasExtStroke ? strokeWidth : ownStrokeW > 0 ? ownStrokeW : shapeFillOff ? 2.5 : 0;
      const isDashed = Boolean(strokeDash || ly.strokeDash);

      return (
        <path
          key={idx}
          d={ly.d}
          fill={fillAttr}
          fillOpacity={fillOp}
          fillRule={ly.fillRule || 'evenodd'}
          stroke={borderCol}
          strokeWidth={borderW}
          strokeDasharray={isDashed ? '6 4' : undefined}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      );
    });

    return (
      <svg {...props}>
        {defs.length > 0 && <defs>{defs}</defs>}
        {paths}
      </svg>
    );
  }

  const gid = makeGid(color, uidSeed);
  const gradNode = buildSvgGradientDef(gid, color, false);
  const gradDef = gradNode ? <defs>{gradNode}</defs> : null;
  const fillCol = gradNode ? `url(#${gid})` : color;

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
