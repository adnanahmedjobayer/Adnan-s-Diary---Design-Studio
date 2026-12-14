import React, { memo, useEffect, useId, useMemo, useState } from 'react';
import {
  gradientToCss,
  parseAnyColor,
  parseGradientCss,
  splitSvgStopColor
} from '../color/colorPalette';

let measureCanvas = null;

function getMeasureCtx() {
  if (typeof document === 'undefined') return null;
  if (!measureCanvas) {
    measureCanvas = document.createElement('canvas');
  }
  return measureCanvas.getContext('2d');
}

function splitGraphemes(str) {
  if (typeof Intl !== 'undefined' && Intl.Segmenter) {
    const seg = new Intl.Segmenter('bn', { granularity: 'grapheme' });
    return Array.from(seg.segment(str), (s) => s.segment);
  }
  return Array.from(str);
}

function wrapLines(ctx, text, maxWidth) {
  const paragraphs = (text || '').split('\n');
  const lines = [];
  for (const para of paragraphs) {
    const words = para.split(' ');
    let current = '';
    for (const word of words) {
      const test = current ? `${current} ${word}` : word;
      if (ctx.measureText(test).width > maxWidth) {
        if (current) {
          lines.push(current);
          current = '';
        }
        if (ctx.measureText(word).width > maxWidth) {
          const chars = splitGraphemes(word);
          let chunk = '';
          for (const ch of chars) {
            const tChunk = chunk + ch;
            if (ctx.measureText(tChunk).width > maxWidth && chunk) {
              lines.push(chunk);
              chunk = ch;
            } else {
              chunk = tChunk;
            }
          }
          current = chunk;
        } else {
          current = word;
        }
      } else {
        current = test;
      }
    }
    lines.push(current);
  }
  return lines;
}

export function getTextNaturalMaxWidth(layer, canvasBoxW = 330) {
  const ctx = getMeasureCtx();
  const padX = layer?.paddingX ?? 0;
  const maxCap = Math.round(canvasBoxW * 1.5);
  if (!ctx || !layer) return Math.min(maxCap, 240);

  const fSize = layer.fontSize || 22;
  const weight = layer.isBold === false ? 400 : 700;
  const style = layer.isItalic ? 'italic ' : '';

  ctx.save();
  ctx.font = `${style}${weight} ${fSize}px "${layer.font || 'sans-serif'}", sans-serif`;
  if ('letterSpacing' in ctx) {
    ctx.letterSpacing = `${layer.letterSpacing ?? 0}px`;
  }
  const rawLines = (layer.text || ' ').split('\n');
  const widest = Math.max(20, ...rawLines.map((ln) => ctx.measureText(ln || ' ').width));
  ctx.restore();

  return Math.max(28, Math.min(maxCap, Math.ceil(widest + 2) + padX * 2));
}

function measureTextMetrics({
  text,
  font,
  fontSize,
  isBold,
  isItalic,
  isUnderline,
  letterSpacing,
  lineHeight,
  strokeEnabled,
  strokeWidth,
  width,
  paddingX,
  canvasBoxW
}) {
  const ctx = getMeasureCtx();
  const padX = paddingX ?? 0;
  const rawParagraphs = (text || ' ').split('\n');
  if (!ctx) {
    return {
      topTrim: 0,
      bottomTrim: 0,
      tightTextW: 120,
      maxWrapW: 280,
      isMultiLine: rawParagraphs.length > 1,
      wrappedText: text || ''
    };
  }

  const weight = isBold === false ? 400 : 700;
  const style = isItalic ? 'italic ' : '';
  const fSize = fontSize || 22;
  const maxWrapW = width
    ? Math.max(20, width - padX * 2)
    : Math.max(20, Math.round((canvasBoxW || 330) * 0.92) - padX * 2);

  ctx.save();
  ctx.font = `${style}${weight} ${fSize}px "${font || 'sans-serif'}", sans-serif`;
  if ('letterSpacing' in ctx) {
    ctx.letterSpacing = `${letterSpacing ?? 0}px`;
  }

  const lines = wrapLines(ctx, text || ' ', maxWrapW);
  const widestLine = Math.max(16, ...lines.map((ln) => ctx.measureText(ln || ' ').width));
  const firstStr = (lines[0] || ' ').trim() || 'Ag';
  const lastStr = (lines[lines.length - 1] || ' ').trim() || 'Ag';
  const mFirst = ctx.measureText(firstStr);
  const mLast = ctx.measureText(lastStr);
  ctx.restore();

  const tightTextW = Math.ceil(widestLine + 2);
  const wrappedText = lines.join('\n');

  if (
    typeof mFirst.fontBoundingBoxAscent !== 'number' ||
    typeof mFirst.actualBoundingBoxAscent !== 'number' ||
    typeof mLast.fontBoundingBoxDescent !== 'number' ||
    typeof mLast.actualBoundingBoxDescent !== 'number'
  ) {
    return {
      topTrim: 0,
      bottomTrim: 0,
      tightTextW,
      maxWrapW,
      isMultiLine: lines.length > 1,
      wrappedText
    };
  }

  const lineBoxH = fSize * (lineHeight ?? 1.2);
  const fTotal1 = mFirst.fontBoundingBoxAscent + mFirst.fontBoundingBoxDescent;
  const halfLead1 = (lineBoxH - fTotal1) / 2;
  const cssTopToBase = mFirst.fontBoundingBoxAscent + halfLead1;
  const rawTopGap = cssTopToBase - mFirst.actualBoundingBoxAscent;

  const fTotal2 = mLast.fontBoundingBoxAscent + mLast.fontBoundingBoxDescent;
  const halfLead2 = (lineBoxH - fTotal2) / 2;
  const cssBaseToBot = mLast.fontBoundingBoxDescent + halfLead2;
  const actualDesc = isUnderline
    ? Math.max(mLast.actualBoundingBoxDescent, fSize * 0.22)
    : mLast.actualBoundingBoxDescent;
  const rawBotGap = cssBaseToBot - actualDesc;

  const strokePad = strokeEnabled ? (strokeWidth ?? 2) * 0.55 : 0;
  const safety = 1.5 + strokePad;

  return {
    topTrim: Number(Math.max(-4, rawTopGap - safety).toFixed(1)),
    bottomTrim: Number(Math.max(-4, rawBotGap - safety).toFixed(1)),
    tightTextW,
    maxWrapW,
    isMultiLine: lines.length > 1,
    wrappedText
  };
}

function buildTextShadow(layer) {
  const shadows = [];

  if (layer.text3dEnabled) {
    const depth = layer.depth3d ?? 6;
    const c3d = layer.color3d || '#475569';
    for (let i = 1; i <= depth; i++) {
      shadows.push(`${(i * 0.8).toFixed(1)}px ${(i * 0.8).toFixed(1)}px 0px ${c3d}`);
    }
  }

  if (layer.embossEnabled) {
    const p = Math.max(1, Math.round((layer.embossIntensity ?? 4) / 3));
    shadows.push(`-${p}px -${p}px 1px rgba(255,255,255,0.65)`);
    shadows.push(`${p}px ${p}px 1px rgba(0,0,0,0.8)`);
  }

  if (layer.shadow) {
    const sx = layer.shadowX ?? 0;
    const sy = layer.shadowY ?? 3;
    const blur = layer.shadowBlur ?? 10;
    const col = layer.shadowColor || 'rgba(0,0,0,0.85)';
    shadows.push(`${sx}px ${sy}px ${blur}px ${col}`);
  }

  return shadows.length ? shadows.join(', ') : 'none';
}

function resolveTextGradient(layer) {
  if (layer.gradCss) {
    const parsed = parseGradientCss(layer.gradCss);
    if (parsed) return { css: layer.gradCss, ...parsed };
  }
  const angle = layer.gradAngle ?? 90;
  const stops =
    Array.isArray(layer.gradStops) && layer.gradStops.length >= 2
      ? layer.gradStops
      : [
          { color: layer.gradColor1 || '#fda4af', pos: 0 },
          { color: layer.gradColor2 || '#38bdf8', pos: 100 }
        ];
  return {
    type: 'linear',
    css: gradientToCss({ type: 'linear', angle, stops }),
    angle,
    cx: 50,
    cy: 50,
    stops
  };
}

function buildCanvasGradientForBox(ctx, gradInfo, x0, y0, boxW, boxH) {
  let grad;
  if (gradInfo.type === 'radial') {
    const rcx = x0 + ((gradInfo.cx ?? 50) / 100) * boxW;
    const rcy = y0 + ((gradInfo.cy ?? 50) / 100) * boxH;
    const cx = x0 + boxW / 2;
    const cy = y0 + boxH / 2;
    const maxR = Math.max(20, Math.hypot(boxW / 2 + Math.abs(rcx - cx), boxH / 2 + Math.abs(rcy - cy)));
    grad = ctx.createRadialGradient(rcx, rcy, 0, rcx, rcy, maxR);
  } else {
    const rad = (((gradInfo.angle ?? 90) - 90) * Math.PI) / 180;
    const dx = Math.cos(rad);
    const dy = Math.sin(rad);
    const halfLen = (Math.abs(boxW * dx) + Math.abs(boxH * dy)) / 2;
    const cx = x0 + boxW / 2;
    const cy = y0 + boxH / 2;
    grad = ctx.createLinearGradient(cx - dx * halfLen, cy - dy * halfLen, cx + dx * halfLen, cy + dy * halfLen);
  }
  gradInfo.stops.forEach((st, idx) => {
    const pos = Math.max(0, Math.min(1, (st.pos ?? (idx / (gradInfo.stops.length - 1)) * 100) / 100));
    grad.addColorStop(pos, st.color);
  });
  return grad;
}

export const TextLayerContent = memo(function TextLayerContent({ layer, canvasBoxW = 330 }) {
  const rawId = useId().replace(/:/g, '');
  const [fontTick, setFontTick] = useState(0);

  useEffect(() => {
    if (typeof document === 'undefined' || !document.fonts) return;
    const weight = layer.isBold === false ? 400 : 700;
    const style = layer.isItalic ? 'italic ' : '';
    const spec = `${style}${weight} ${layer.fontSize || 22}px "${layer.font || 'sans-serif'}"`;
    if (layer.font === 'sans-serif' || document.fonts.check?.(spec)) return;

    let active = true;
    const bump = () => {
      if (active) setFontTick((t) => t + 1);
    };
    document.fonts.load(spec).then(bump).catch(() => {});
    document.fonts.ready.then(bump);
    document.fonts.addEventListener?.('loadingdone', bump);
    return () => {
      active = false;
      document.fonts.removeEventListener?.('loadingdone', bump);
    };
  }, [layer.font, layer.fontSize, layer.isBold, layer.isItalic]);

  const curve = layer.curve ?? 0;
  const padX = layer.paddingX ?? 0;
  const padY = layer.paddingY ?? 0;
  const fontWeight = layer.isBold === false ? 400 : 700;
  const fontStyle = layer.isItalic ? 'italic' : 'normal';
  const textDecoration = layer.isUnderline ? 'underline' : 'none';
  const letterSpacing = `${layer.letterSpacing ?? 0}px`;
  const lineHeight = layer.lineHeight ?? 1.2;
  const align = layer.align || 'center';

  const metrics = useMemo(
    () =>
      measureTextMetrics({
        text: layer.text,
        font: layer.font,
        fontSize: layer.fontSize,
        isBold: layer.isBold,
        isItalic: layer.isItalic,
        isUnderline: layer.isUnderline,
        letterSpacing: layer.letterSpacing,
        lineHeight,
        strokeEnabled: layer.strokeEnabled,
        strokeWidth: layer.strokeWidth,
        width: layer.width,
        paddingX: padX,
        canvasBoxW
      }),
    [
      layer.text,
      layer.font,
      layer.fontSize,
      layer.isBold,
      layer.isItalic,
      layer.isUnderline,
      layer.letterSpacing,
      lineHeight,
      layer.strokeEnabled,
      layer.strokeWidth,
      layer.width,
      padX,
      canvasBoxW,
      fontTick
    ]
  );

  const hasClippedFill = Boolean(layer.textureSrc || layer.colorMode === 'gradient');
  const combinedShadow = buildTextShadow(layer);
  const gradInfo = layer.colorMode === 'gradient' ? resolveTextGradient(layer) : null;
  const hasAlphaGrad = Boolean(
    gradInfo && gradInfo.stops.some((st) => (parseAnyColor(st.color)?.a ?? 1) < 0.99)
  );
  const alphaShadowFilter =
    hasAlphaGrad && layer.shadow
      ? `drop-shadow(${layer.shadowX ?? 0}px ${layer.shadowY ?? 3}px ${Math.max(1, Math.round((layer.shadowBlur ?? 10) / 2))}px ${layer.shadowColor || 'rgba(0,0,0,0.85)'})`
      : undefined;

  const has3dOrSkew =
    (layer.rotateX ?? 0) !== 0 ||
    (layer.rotateY ?? 0) !== 0 ||
    (layer.skewX ?? 0) !== 0 ||
    (layer.skewY ?? 0) !== 0;

  const transform3d = has3dOrSkew
    ? [
        'perspective(420px)',
        `rotateX(${layer.rotateX ?? 0}deg)`,
        `rotateY(${layer.rotateY ?? 0}deg)`,
        `skew(${layer.skewX ?? 0}deg, ${layer.skewY ?? 0}deg)`
      ].join(' ')
    : undefined;

  const boxStyle = {
    position: 'relative',
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    padding: `${padY}px ${padX}px`,
    backgroundColor: layer.textBgEnabled ? (layer.textBgColor || '#0f172a') : 'transparent',
    borderRadius: layer.textBgEnabled ? `${layer.textBgRadius ?? 8}px` : 0,
    opacity: layer.opacity ?? 1,
    ...(transform3d ? { transform: transform3d, transformStyle: 'preserve-3d' } : {})
  };

  const isJustify = align === 'justify';
  const displayText = isJustify ? layer.text : metrics.wrappedText;

  const baseTextStyle = {
    fontFamily: `'${layer.font}', sans-serif`,
    fontSize: `${layer.fontSize}px`,
    fontWeight,
    fontStyle,
    textDecoration,
    letterSpacing,
    lineHeight,
    textAlign: align,
    whiteSpace: isJustify ? 'pre-wrap' : 'pre',
    overflowWrap: isJustify ? 'anywhere' : 'normal',
    width: isJustify && metrics.isMultiLine ? `${metrics.tightTextW}px` : 'max-content',
    maxWidth: isJustify ? `${metrics.maxWrapW}px` : 'none',
    WebkitTextStroke: layer.strokeEnabled ? `${layer.strokeWidth ?? 2}px ${layer.strokeColor || '#000000'}` : '0px transparent',
    paintOrder: 'stroke fill'
  };

  const fillStyle = layer.textureSrc
    ? {
        backgroundImage: `url(${layer.textureSrc})`,
        backgroundSize: `${layer.textureScale ?? 100}%`,
        backgroundPosition: 'center',
        WebkitBackgroundClip: 'text',
        backgroundClip: 'text',
        WebkitTextFillColor: 'transparent',
        color: 'transparent'
      }
    : gradInfo
    ? {
        backgroundImage: gradInfo.css,
        WebkitBackgroundClip: 'text',
        backgroundClip: 'text',
        WebkitTextFillColor: 'transparent',
        color: 'transparent'
      }
    : {
        color: layer.color || '#f8fafc'
      };

  if (Math.abs(curve) > 1) {
    const w = layer.width || Math.max(90, Math.min(300, Math.round(metrics.tightTextW + 24)));
    const fz = layer.fontSize || 22;
    const arcDepth = Math.abs(curve / 100) * Math.max(70, fz * 3.2);
    const h = Math.max(fz * 1.8, Math.round(fz * 1.8 + arcDepth));
    const midY = h / 2;
    const bend = (curve / 100) * (h * 0.85);
    const pathId = `curve_${rawId}`;
    const gradId = `grad_${rawId}`;
    const strokeCol = layer.strokeEnabled ? (layer.strokeColor || '#000000') : 'none';
    const strokeW = layer.strokeEnabled ? (layer.strokeWidth ?? 2) * 1.4 : 0;

    let gx1 = '0%', gy1 = '0%', gx2 = '100%', gy2 = '0%';
    if (gradInfo && gradInfo.type !== 'radial') {
      const rad = (((gradInfo.angle ?? 90) - 90) * Math.PI) / 180;
      const dx = Math.cos(rad) * 50;
      const dy = Math.sin(rad) * 50;
      gx1 = `${(50 - dx).toFixed(1)}%`;
      gy1 = `${(50 - dy).toFixed(1)}%`;
      gx2 = `${(50 + dx).toFixed(1)}%`;
      gy2 = `${(50 + dy).toFixed(1)}%`;
    }

    return (
      <div style={boxStyle}>
        <svg
          xmlns="http://www.w3.org/2000/svg"
          width={layer.width ? '100%' : w}
          height={h}
          viewBox={`0 0 ${w} ${h}`}
          style={{ overflow: 'visible', display: 'block' }}
        >
          <defs>
            <path id={pathId} d={`M 10 ${midY} Q ${w / 2} ${midY - bend} ${w - 10} ${midY}`} fill="none" />
            {gradInfo && gradInfo.type === 'radial' && (
              <radialGradient
                id={gradId}
                cx={`${gradInfo.cx ?? 50}%`}
                cy={`${gradInfo.cy ?? 50}%`}
                r="65%"
              >
                {gradInfo.stops.map((st, idx) => {
                  const s = splitSvgStopColor(st.color);
                  return (
                    <stop key={idx} offset={`${Math.max(0, Math.min(100, st.pos))}%`} stopColor={s.color} stopOpacity={s.opacity} />
                  );
                })}
              </radialGradient>
            )}
            {gradInfo && gradInfo.type !== 'radial' && (
              <linearGradient id={gradId} x1={gx1} y1={gy1} x2={gx2} y2={gy2}>
                {gradInfo.stops.map((st, idx) => {
                  const s = splitSvgStopColor(st.color);
                  return (
                    <stop key={idx} offset={`${Math.max(0, Math.min(100, st.pos))}%`} stopColor={s.color} stopOpacity={s.opacity} />
                  );
                })}
              </linearGradient>
            )}
          </defs>
          <text
            fill={gradInfo ? `url(#${gradId})` : (layer.color || '#f8fafc')}
            stroke={strokeCol}
            strokeWidth={strokeW}
            paintOrder="stroke fill"
            style={{
              fontFamily: `'${layer.font}', sans-serif`,
              fontSize: `${fz}px`,
              fontWeight,
              fontStyle,
              letterSpacing,
              filter: layer.shadow ? `drop-shadow(${layer.shadowX ?? 0}px ${layer.shadowY ?? 3}px ${(layer.shadowBlur ?? 8) / 2}px ${layer.shadowColor || 'rgba(0,0,0,0.85)'})` : 'none'
            }}
          >
            <textPath href={`#${pathId}`} startOffset="50%" textAnchor="middle">
              {layer.text.replace(/\n/g, ' ')}
            </textPath>
          </text>
        </svg>
      </div>
    );
  }

  return (
    <div style={boxStyle}>
      <div
        style={{
          position: 'relative',
          marginTop: `${-metrics.topTrim}px`,
          marginBottom: `${-metrics.bottomTrim}px`
        }}
      >
        {hasClippedFill && !hasAlphaGrad && combinedShadow !== 'none' && (
          <div
            aria-hidden="true"
            style={{
              ...baseTextStyle,
              position: 'absolute',
              inset: 0,
              color: 'transparent',
              textShadow: combinedShadow,
              pointerEvents: 'none'
            }}
          >
            {displayText}
          </div>
        )}

        <div
          style={{
            ...baseTextStyle,
            ...fillStyle,
            position: 'relative',
            textShadow: hasClippedFill ? 'none' : combinedShadow,
            filter: alphaShadowFilter
          }}
        >
          {displayText}
        </div>
      </div>

      {layer.shadow3dEnabled && (
        <div
          aria-hidden="true"
          style={{
            position: 'absolute',
            left: '12%',
            right: '12%',
            bottom: `-${layer.shadow3dY ?? 18}px`,
            height: 12,
            borderRadius: '50%',
            background: 'rgba(0,0,0,0.85)',
            opacity: (layer.shadow3dOpacity ?? 50) / 100,
            filter: `blur(${layer.shadow3dBlur ?? 8}px)`,
            pointerEvents: 'none'
          }}
        />
      )}

      {layer.reflectionEnabled && (
        <div
          aria-hidden="true"
          style={{
            ...baseTextStyle,
            ...fillStyle,
            opacity: (layer.reflectionOpacity ?? 45) / 100,
            transform: `scaleY(-1) translateY(-${layer.reflectionOffset ?? 4}px)`,
            transformOrigin: 'bottom center',
            maskImage: 'linear-gradient(to top, rgba(0,0,0,0.9), transparent 85%)',
            WebkitMaskImage: 'linear-gradient(to top, rgba(0,0,0,0.9), transparent 85%)',
            pointerEvents: 'none',
            marginTop: 2
          }}
        >
          {displayText}
        </div>
      )}
    </div>
  );
});

function drawRoundedRect(ctx, x, y, w, h, r) {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
}

export async function drawTextLayerOnCanvas(ctx, layer, scale) {
  const fSize = (layer.fontSize || 22) * scale;
  const weight = layer.isBold === false ? 400 : 700;
  const style = layer.isItalic ? 'italic ' : '';

  if (layer.font && layer.font !== 'sans-serif') {
    try {
      await document.fonts.load(`${style}${weight} ${fSize}px "${layer.font}"`);
    } catch {}
  }

  ctx.save();
  const sx = Math.tan(((layer.skewX ?? 0) * Math.PI) / 180);
  const sy = Math.tan(((layer.skewY ?? 0) * Math.PI) / 180);
  const scaleRx = Math.max(0.25, Math.cos(((layer.rotateY ?? 0) * Math.PI) / 180));
  const scaleRy = Math.max(0.25, Math.cos(((layer.rotateX ?? 0) * Math.PI) / 180));
  ctx.transform(scaleRx, sy * scaleRx, sx * scaleRy, scaleRy, 0, 0);

  ctx.font = `${style}${weight} ${fSize}px "${layer.font || 'sans-serif'}", sans-serif`;
  if ('letterSpacing' in ctx) {
    ctx.letterSpacing = `${(layer.letterSpacing ?? 0) * scale}px`;
  }

  const padX = (layer.paddingX ?? 0) * scale;
  const padY = (layer.paddingY ?? 0) * scale;
  const lineH = fSize * (layer.lineHeight ?? 1.2);

  const canvasMaxW = (ctx.canvas?.width ? ctx.canvas.width * 0.92 : 304 * scale) - padX * 2;
  const maxWrapW = layer.width
    ? Math.max(20 * scale, layer.width * scale - padX * 2)
    : Math.max(20 * scale, canvasMaxW);
  const lines = wrapLines(ctx, layer.text, maxWrapW);
  const measuredMaxW = Math.max(1, ...lines.map((ln) => ctx.measureText(ln || ' ').width));
  const boxW = measuredMaxW + padX * 2;

  const firstM = ctx.measureText((lines[0] || ' ').trim() || 'Ag');
  const lastM = ctx.measureText((lines[lines.length - 1] || ' ').trim() || 'Ag');
  const inkAsc =
    typeof firstM.actualBoundingBoxAscent === 'number'
      ? firstM.actualBoundingBoxAscent
      : fSize * 0.72;
  const inkDesc =
    typeof lastM.actualBoundingBoxDescent === 'number'
      ? lastM.actualBoundingBoxDescent
      : fSize * 0.22;
  const visualH = Math.max(fSize * 0.6, (lines.length - 1) * lineH + inkAsc + inkDesc);
  const firstBaselineY = -visualH / 2 + inkAsc;

  let loadedTexImg = null;
  if (layer.textureSrc) {
    try {
      const tImg = new Image();
      if (!layer.textureSrc.startsWith('data:') && !layer.textureSrc.startsWith('blob:')) {
        tImg.crossOrigin = 'anonymous';
      }
      tImg.src = layer.textureSrc;
      await tImg.decode();
      loadedTexImg = tImg;
    } catch {}
  }

  const gradInfo = !loadedTexImg && layer.colorMode === 'gradient' ? resolveTextGradient(layer) : null;

  if (Math.abs(layer.curve ?? 0) > 1) {
    const curveVal = layer.curve;
    const str = layer.text.replace(/\n/g, ' ');
    const chars = splitGraphemes(str);
    const radius = Math.max(90 * scale, (14000 / Math.abs(curveVal)) * scale);
    const dir = curveVal > 0 ? 1 : -1;
    const widths = chars.map((ch) => ctx.measureText(ch).width);
    const totalArcW = widths.reduce((a, b) => a + b, 0);

    const placements = [];
    let angle = -(totalArcW / radius) / 2;
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;

    for (let i = 0; i < chars.length; i++) {
      const cw = widths[i];
      angle += cw / (2 * radius);
      const rot = dir * angle;
      const cx = Math.sin(rot) * radius * dir;
      const cy = dir * radius - Math.cos(rot) * radius * dir;
      placements.push({ ch: chars[i], cx, cy, rot });
      const padChar = fSize + (layer.strokeEnabled ? (layer.strokeWidth ?? 2) * 2 * scale : 0);
      minX = Math.min(minX, cx - padChar);
      maxX = Math.max(maxX, cx + padChar);
      minY = Math.min(minY, cy - padChar);
      maxY = Math.max(maxY, cy + padChar);
      angle += cw / (2 * radius);
    }

    if (placements.length) {
      const offW = Math.max(4, Math.ceil(maxX - minX));
      const offH = Math.max(4, Math.ceil(maxY - minY));
      const off = document.createElement('canvas');
      off.width = offW;
      off.height = offH;
      const oCtx = off.getContext('2d');

      const fillCan = document.createElement('canvas');
      fillCan.width = offW;
      fillCan.height = offH;
      const fCtx = fillCan.getContext('2d');
      fCtx.font = ctx.font;
      fCtx.textAlign = 'center';
      fCtx.textBaseline = 'middle';
      fCtx.fillStyle = loadedTexImg || gradInfo ? '#ffffff' : (layer.color || '#f8fafc');

      if (layer.strokeEnabled) {
        oCtx.font = ctx.font;
        oCtx.textAlign = 'center';
        oCtx.textBaseline = 'middle';
        oCtx.strokeStyle = layer.strokeColor || '#000000';
        oCtx.lineWidth = (layer.strokeWidth ?? 2) * 2 * scale;
        oCtx.lineJoin = 'round';
      }

      for (const p of placements) {
        const px = p.cx - minX;
        const py = p.cy - minY;
        if (layer.strokeEnabled) {
          oCtx.save();
          oCtx.translate(px, py);
          oCtx.rotate(p.rot);
          oCtx.strokeText(p.ch, 0, 0);
          oCtx.restore();
        }
        fCtx.save();
        fCtx.translate(px, py);
        fCtx.rotate(p.rot);
        fCtx.fillText(p.ch, 0, 0);
        fCtx.restore();
      }

      if (loadedTexImg) {
        const pat = fCtx.createPattern(loadedTexImg, 'repeat');
        if (pat) {
          if (pat.setTransform && typeof DOMMatrix !== 'undefined') {
            const ts = (layer.textureScale ?? 100) / 100;
            const tileW = offW * ts;
            const patScale = tileW / (loadedTexImg.naturalWidth || 1);
            pat.setTransform(new DOMMatrix().scale(patScale));
          }
          fCtx.globalCompositeOperation = 'source-in';
          fCtx.fillStyle = pat;
          fCtx.fillRect(0, 0, offW, offH);
        }
      } else if (gradInfo) {
        fCtx.globalCompositeOperation = 'source-in';
        fCtx.fillStyle = buildCanvasGradientForBox(fCtx, gradInfo, 0, 0, offW, offH);
        fCtx.fillRect(0, 0, offW, offH);
      }

      oCtx.drawImage(fillCan, 0, 0);

      if (layer.shadow) {
        ctx.shadowColor = layer.shadowColor || 'rgba(0,0,0,0.85)';
        ctx.shadowBlur = (layer.shadowBlur ?? 10) * scale;
        ctx.shadowOffsetX = (layer.shadowX ?? 0) * scale;
        ctx.shadowOffsetY = (layer.shadowY ?? 3) * scale;
      }
      ctx.drawImage(off, minX, minY);
    }

    ctx.restore();
    return;
  }

  if (layer.textBgEnabled) {
    ctx.fillStyle = layer.textBgColor || '#0f172a';
    drawRoundedRect(
      ctx,
      -boxW / 2,
      -visualH / 2 - padY,
      boxW,
      visualH + padY * 2,
      (layer.textBgRadius ?? 8) * scale
    );
    ctx.fill();
  }

  if (layer.shadow3dEnabled) {
    ctx.save();
    ctx.globalAlpha *= (layer.shadow3dOpacity ?? 50) / 100;
    ctx.fillStyle = 'rgba(0,0,0,0.85)';
    ctx.filter = `blur(${(layer.shadow3dBlur ?? 8) * scale}px)`;
    ctx.beginPath();
    ctx.ellipse(0, visualH / 2 + padY + (layer.shadow3dY ?? 18) * scale, boxW * 0.36, 7 * scale, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  let fillStyle = layer.color || '#f8fafc';
  if (gradInfo) {
    fillStyle = buildCanvasGradientForBox(
      ctx,
      gradInfo,
      -boxW / 2,
      -visualH / 2 - padY,
      boxW,
      visualH + padY * 2
    );
  }
  if (loadedTexImg) {
    const pattern = ctx.createPattern(loadedTexImg, 'repeat');
    if (pattern) {
      if (pattern.setTransform && typeof DOMMatrix !== 'undefined') {
        const ts = (layer.textureScale ?? 100) / 100;
        const tileW = boxW * ts;
        const patScale = tileW / (loadedTexImg.naturalWidth || 1);
        const tileH = (loadedTexImg.naturalHeight || 1) * patScale;
        pattern.setTransform(new DOMMatrix().translate(-tileW / 2, -tileH / 2).scale(patScale));
      }
      fillStyle = pattern;
    }
  }

  const align = layer.align || 'center';
  ctx.textAlign = align === 'justify' ? 'center' : align;
  ctx.textBaseline = 'alphabetic';
  const anchorX = align === 'left' ? -boxW / 2 + padX : align === 'right' ? boxW / 2 - padX : 0;

  const renderLinesPass = (passStyle, dx = 0, dy = 0, useStroke = false) => {
    lines.forEach((line, idx) => {
      const yOff = firstBaselineY + idx * lineH + dy;
      if (useStroke && layer.strokeEnabled) {
        ctx.strokeStyle = layer.strokeColor || '#000000';
        ctx.lineWidth = (layer.strokeWidth ?? 2) * 2 * scale;
        ctx.lineJoin = 'round';
        ctx.strokeText(line, anchorX + dx, yOff);
      }
      ctx.fillStyle = passStyle;
      ctx.fillText(line, anchorX + dx, yOff);
      if (!useStroke && layer.isUnderline) {
        const lw = ctx.measureText(line).width;
        const ux = align === 'left' ? anchorX : align === 'right' ? anchorX - lw : anchorX - lw / 2;
        ctx.fillRect(ux + dx, yOff + Math.max(2 * scale, fSize * 0.14), lw, Math.max(1.5, fSize * 0.06));
      }
    });
  };

  if (layer.text3dEnabled) {
    const depth = layer.depth3d ?? 6;
    const c3d = layer.color3d || '#475569';
    for (let i = depth; i >= 1; i--) {
      renderLinesPass(c3d, i * 0.8 * scale, i * 0.8 * scale, false);
    }
  }

  if (layer.embossEnabled) {
    const p = Math.max(1, (layer.embossIntensity ?? 4) / 3) * scale;
    renderLinesPass('rgba(255,255,255,0.65)', -p, -p, false);
    renderLinesPass('rgba(0,0,0,0.8)', p, p, false);
  }

  ctx.save();
  if (layer.shadow) {
    ctx.shadowColor = layer.shadowColor || 'rgba(0,0,0,0.85)';
    ctx.shadowBlur = (layer.shadowBlur ?? 10) * scale;
    ctx.shadowOffsetX = (layer.shadowX ?? 0) * scale;
    ctx.shadowOffsetY = (layer.shadowY ?? 3) * scale;
  }
  renderLinesPass(fillStyle, 0, 0, true);
  ctx.restore();

  if (layer.reflectionEnabled) {
    ctx.save();
    ctx.globalAlpha *= (layer.reflectionOpacity ?? 45) / 100;
    ctx.translate(0, visualH + padY * 2 + (layer.reflectionOffset ?? 4) * scale);
    ctx.scale(1, -1);
    renderLinesPass(fillStyle, 0, 0, false);
    ctx.restore();
  }

  ctx.restore();
}
