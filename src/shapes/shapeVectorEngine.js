function f(n) {
  return Number(n.toFixed(2));
}

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function chaikinSmooth(pts, passes = 2) {
  let cur = pts;
  for (let p = 0; p < passes; p++) {
    if (cur.length < 3) break;
    const next = [cur[0]];
    for (let i = 0; i < cur.length - 1; i++) {
      const a = cur[i];
      const b = cur[i + 1];
      next.push({ x: a.x * 0.75 + b.x * 0.25, y: a.y * 0.75 + b.y * 0.25 });
      next.push({ x: a.x * 0.25 + b.x * 0.75, y: a.y * 0.25 + b.y * 0.75 });
    }
    next.push(cur[cur.length - 1]);
    cur = next;
  }
  return cur;
}

function ribbonToSvgPath(leftPts, rightPts) {
  if (leftPts.length < 2 || rightPts.length < 2) return '';
  const all = [...leftPts, ...[...rightPts].reverse()];
  const n = all.length;
  let d = `M ${f((all[n - 1].x + all[0].x) / 2)} ${f((all[n - 1].y + all[0].y) / 2)}`;
  for (let i = 0; i < n; i++) {
    const curr = all[i];
    const next = all[(i + 1) % n];
    const mx = (curr.x + next.x) / 2;
    const my = (curr.y + next.y) / 2;
    d += ` Q ${f(curr.x)} ${f(curr.y)} ${f(mx)} ${f(my)}`;
  }
  return d + ' Z';
}

export function buildBrushVectorPath(rawPts, { brush = 'calligraphy', width = 6, nibAngle = 45 } = {}) {
  if (!rawPts || rawPts.length < 2) return '';
  const pts = chaikinSmooth(rawPts, brush === 'bristle' ? 1 : 2);
  const n = pts.length;
  const nibRad = (nibAngle * Math.PI) / 180;
  const nibSin = Math.sin(nibRad);
  const nibCos = Math.cos(nibRad);

  if (brush === 'scatter') {
    const paths = [];
    let lastPos = null;
    const minStep = Math.max(4, width * 1.4);
    for (let i = 0; i < n; i++) {
      const p = pts[i];
      if (lastPos && Math.hypot(p.x - lastPos.x, p.y - lastPos.y) < minStep) continue;
      lastPos = p;
      const seed = (i * 19 + Math.round(p.x * 3 + p.y * 5)) % 100;
      const ox = ((seed % 11) - 5) * 0.7;
      const oy = (((seed * 7) % 11) - 5) * 0.7;
      const cx = clamp(p.x + ox, 2, 98);
      const cy = clamp(p.y + oy, 2, 98);
      const r = Math.max(0.9, (width * 0.32) * (0.6 + (seed % 5) * 0.16));
      if (i % 3 === 0) {
        const ir = r * 0.28;
        paths.push(
          `M ${f(cx)} ${f(cy - r * 1.6)} L ${f(cx + ir)} ${f(cy - ir)} L ${f(cx + r * 1.6)} ${f(cy)} L ${f(cx + ir)} ${f(cy + ir)} L ${f(cx)} ${f(cy + r * 1.6)} L ${f(cx - ir)} ${f(cy + ir)} L ${f(cx - r * 1.6)} ${f(cy)} L ${f(cx - ir)} ${f(cy - ir)} Z`
        );
      } else {
        paths.push(
          `M ${f(cx)} ${f(cy - r)} A ${f(r)} ${f(r)} 0 1 0 ${f(cx)} ${f(cy + r)} A ${f(r)} ${f(r)} 0 1 0 ${f(cx)} ${f(cy - r)} Z`
        );
      }
    }
    return paths.join(' ');
  }

  const leftPts = [];
  const rightPts = [];

  for (let i = 0; i < n; i++) {
    const prev = pts[Math.max(0, i - 1)];
    const curr = pts[i];
    const next = pts[Math.min(n - 1, i + 1)];
    const tx = next.x - prev.x;
    const ty = next.y - prev.y;
    const len = Math.hypot(tx, ty) || 1;
    const ux = tx / len;
    const uy = ty / len;
    const nx = -uy;
    const ny = ux;
    const tNorm = i / Math.max(1, n - 1);
    const tipFade = Math.min(1, Math.sin(Math.PI * tNorm) * 2.2 + 0.12);

    let halfR = width * 0.5;
    if (brush === 'calligraphy') {
      const proj = Math.abs(ux * nibSin - uy * nibCos);
      halfR = width * (0.18 + 0.72 * proj) * Math.min(1, tipFade * 1.35);
    } else if (brush === 'taper') {
      const segLen = Math.hypot(next.x - curr.x, next.y - curr.y);
      const speedFactor = clamp(1.25 - segLen * 0.08, 0.55, 1.2);
      halfR = width * 0.75 * Math.pow(Math.sin(Math.PI * tNorm), 0.55) * speedFactor;
      halfR = Math.max(0.35, halfR);
    } else if (brush === 'bristle') {
      const jag = 0.65 + 0.45 * Math.abs(Math.sin(i * 2.7 + curr.x * 0.4));
      halfR = width * 0.68 * jag * Math.min(1, tipFade * 1.4);
    }

    leftPts.push({ x: clamp(curr.x + nx * halfR, 0.5, 99.5), y: clamp(curr.y + ny * halfR, 0.5, 99.5) });
    rightPts.push({ x: clamp(curr.x - nx * halfR, 0.5, 99.5), y: clamp(curr.y - ny * halfR, 0.5, 99.5) });
  }

  let d = ribbonToSvgPath(leftPts, rightPts);

  if (brush === 'bristle' && n >= 4) {
    const streaks = [-0.72, 0.76];
    for (let s = 0; s < streaks.length; s++) {
      const offFactor = streaks[s];
      const sL = [];
      const sR = [];
      for (let i = 1; i < n - 1; i++) {
        if ((i + s) % 5 === 0 && sL.length >= 2) break;
        const prev = pts[i - 1];
        const curr = pts[i];
        const next = pts[i + 1];
        const len = Math.hypot(next.x - prev.x, next.y - prev.y) || 1;
        const nx = -(next.y - prev.y) / len;
        const ny = (next.x - prev.x) / len;
        const offset = width * 0.78 * offFactor;
        const thin = Math.max(0.35, width * 0.14);
        sL.push({ x: clamp(curr.x + nx * (offset + thin), 0.5, 99.5), y: clamp(curr.y + ny * (offset + thin), 0.5, 99.5) });
        sR.push({ x: clamp(curr.x + nx * (offset - thin), 0.5, 99.5), y: clamp(curr.y + ny * (offset - thin), 0.5, 99.5) });
      }
      if (sL.length >= 2) {
        d += ' ' + ribbonToSvgPath(sL, sR);
      }
    }
  }

  return d;
}

function rdpSimplify(pts, eps) {
  if (pts.length <= 3) return pts;
  let maxDist = 0;
  let maxIdx = 0;
  const first = pts[0];
  const last = pts[pts.length - 1];
  const dx = last.x - first.x;
  const dy = last.y - first.y;
  const denom = Math.hypot(dx, dy) || 1;

  for (let i = 1; i < pts.length - 1; i++) {
    const d = Math.abs(dy * pts[i].x - dx * pts[i].y + last.x * first.y - last.y * first.x) / denom;
    if (d > maxDist) {
      maxDist = d;
      maxIdx = i;
    }
  }
  if (maxDist > eps) {
    const left = rdpSimplify(pts.slice(0, maxIdx + 1), eps);
    const right = rdpSimplify(pts.slice(maxIdx), eps);
    return [...left.slice(0, -1), ...right];
  }
  return [first, last];
}

function isCrackActive(grid, w, h, vx, vy, d) {
  const get = (gx, gy) => {
    if (gx < 0 || gy < 0 || gx >= w || gy >= h) return 0;
    return grid[gy * w + gx];
  };
  if (d === 0) return get(vx, vy - 1) === 0 && get(vx, vy) === 1;
  if (d === 1) return get(vx, vy) === 0 && get(vx - 1, vy) === 1;
  if (d === 2) return get(vx - 1, vy) === 0 && get(vx - 1, vy - 1) === 1;
  return get(vx - 1, vy - 1) === 0 && get(vx, vy - 1) === 1;
}

export function traceBinaryGridToSvgPath(grid, w, h, { detail = 2, smooth = 1 } = {}) {
  const vw = w + 1;
  const vh = h + 1;
  const visited = new Uint8Array(vw * vh * 4);
  const dirsX = [1, 0, -1, 0];
  const dirsY = [0, 1, 0, -1];
  const eps = clamp(3.1 - detail * 0.48, 0.55, 2.8);
  const paths = [];

  for (let sy = 0; sy < vh; sy++) {
    for (let sx = 0; sx < vw; sx++) {
      for (let sd = 0; sd < 4; sd++) {
        const sKey = (sy * vw + sx) * 4 + sd;
        if (visited[sKey] || !isCrackActive(grid, w, h, sx, sy, sd)) continue;

        const loop = [];
        let vx = sx;
        let vy = sy;
        let d = sd;
        let guard = 0;

        while (guard < 30000) {
          guard++;
          const key = (vy * vw + vx) * 4 + d;
          if (visited[key]) break;
          visited[key] = 1;
          loop.push({ x: (vx / w) * 96 + 2, y: (vy / h) * 96 + 2 });

          const nx = vx + dirsX[d];
          const ny = vy + dirsY[d];
          const candDirs = [(d + 1) % 4, d, (d + 3) % 4];
          let nextD = -1;
          for (const cd of candDirs) {
            if (isCrackActive(grid, w, h, nx, ny, cd)) {
              nextD = cd;
              break;
            }
          }
          if (nextD === -1) break;
          vx = nx;
          vy = ny;
          d = nextD;
          if (vx === sx && vy === sy && d === sd) break;
        }

        if (loop.length >= 6) {
          let pts = rdpSimplify(loop, eps);
          if (smooth >= 1 && pts.length >= 4) {
            const p0 = pts[0];
            const pn = pts[pts.length - 1];
            const closedLoop = [...pts, p0];
            const sm = chaikinSmooth(closedLoop, Math.min(2, smooth));
            pts = sm.slice(0, -1);
            if (pts.length >= 3 && pn) {
              const nn = pts.length;
              let seg = `M ${f((pts[nn - 1].x + pts[0].x) / 2)} ${f((pts[nn - 1].y + pts[0].y) / 2)}`;
              for (let i = 0; i < nn; i++) {
                const a = pts[i];
                const b = pts[(i + 1) % nn];
                seg += ` Q ${f(a.x)} ${f(a.y)} ${f((a.x + b.x) / 2)} ${f((a.y + b.y) / 2)}`;
              }
              paths.push(seg + ' Z');
            }
          } else if (pts.length >= 3) {
            paths.push(
              pts.map((p, i) => `${i === 0 ? 'M' : 'L'} ${f(p.x)} ${f(p.y)}`).join(' ') + ' Z'
            );
          }
        }
      }
    }
  }

  return paths.join(' ');
}

export async function traceImageToSvgPath(
  imageSrc,
  { mode = 'dark', threshold = 135, invert = false, detail = 3, smooth = 1 } = {}
) {
  const img = new Image();
  if (imageSrc && !imageSrc.startsWith('data:') && !imageSrc.startsWith('blob:')) {
    img.crossOrigin = 'anonymous';
  }
  img.src = imageSrc;
  await img.decode();

  const dim = 128;
  const can = document.createElement('canvas');
  can.width = dim;
  can.height = dim;
  const ctx = can.getContext('2d', { willReadFrequently: true });
  ctx.clearRect(0, 0, dim, dim);

  const r = (img.naturalWidth || 1) / (img.naturalHeight || 1);
  let dw = dim - 8;
  let dh = dim - 8;
  if (r > 1) dh = dw / r;
  else dw = dh * r;
  ctx.drawImage(img, (dim - dw) / 2, (dim - dh) / 2, dw, dh);

  const data = ctx.getImageData(0, 0, dim, dim).data;
  const grid = new Uint8Array(dim * dim);

  for (let i = 0; i < dim * dim; i++) {
    const idx = i * 4;
    const red = data[idx];
    const green = data[idx + 1];
    const blue = data[idx + 2];
    const alpha = data[idx + 3];
    const lum = 0.299 * red + 0.587 * green + 0.114 * blue;

    let hit = 0;
    if (mode === 'alpha') {
      hit = alpha > threshold ? 1 : 0;
    } else if (mode === 'light') {
      hit = alpha > 40 && lum > threshold ? 1 : 0;
    } else {
      hit = alpha > 40 && lum < threshold ? 1 : 0;
    }
    if (invert) hit = hit ? 0 : 1;
    grid[i] = hit;
  }

  return traceBinaryGridToSvgPath(grid, dim, dim, { detail, smooth });
}

export function runBooleanShapeOp(
  pathA,
  fillRuleA = 'evenodd',
  pathB,
  fillRuleB = 'evenodd',
  { op = 'subtract', bx = 0, by = 0, bScale = 0.65, bRot = 0 } = {}
) {
  const dim = 128;
  const can = document.createElement('canvas');
  can.width = dim;
  can.height = dim;
  const ctx = can.getContext('2d', { willReadFrequently: true });

  const drawSvgPath = (dStr, fRule, xform = null) => {
    if (!dStr) return;
    ctx.save();
    ctx.scale(dim / 100, dim / 100);
    if (xform) {
      ctx.translate(50 + xform.bx, 50 + xform.by);
      ctx.rotate((xform.bRot * Math.PI) / 180);
      ctx.scale(xform.bScale, xform.bScale);
      ctx.translate(-50, -50);
    }
    ctx.fillStyle = '#ffffff';
    try {
      const p2d = new Path2D(dStr);
      ctx.fill(p2d, fRule || 'evenodd');
    } catch {}
    ctx.restore();
  };

  drawSvgPath(pathA, fillRuleA);

  if (op === 'subtract') ctx.globalCompositeOperation = 'destination-out';
  else if (op === 'intersect') ctx.globalCompositeOperation = 'source-in';
  else if (op === 'exclude') ctx.globalCompositeOperation = 'xor';
  else ctx.globalCompositeOperation = 'source-over';

  drawSvgPath(pathB, fillRuleB, { bx, by, bScale, bRot });

  const data = ctx.getImageData(0, 0, dim, dim).data;
  const grid = new Uint8Array(dim * dim);
  for (let i = 0; i < dim * dim; i++) {
    grid[i] = data[i * 4 + 3] > 110 ? 1 : 0;
  }

  return traceBinaryGridToSvgPath(grid, dim, dim, { detail: 3, smooth: 1 });
}

export function applyDoodleWiggle(dStr, amount = 1.6) {
  if (!dStr) return '';
  let idx = 0;
  return dStr.replace(/(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)/g, (_, sx, sy) => {
    idx++;
    const x = parseFloat(sx);
    const y = parseFloat(sy);
    const ox = Math.sin(idx * 2.3 + x * 0.7) * amount;
    const oy = Math.cos(idx * 1.9 + y * 0.7) * amount;
    return `${f(clamp(x + ox, 1, 99))} ${f(clamp(y + oy, 1, 99))}`;
  });
}
