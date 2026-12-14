function f(n) {
  return Number(n.toFixed(2));
}

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

export function makeNode(x, y, inX = 0, inY = 0, outX = 0, outY = 0, mode = 'corner') {
  return { x, y, inX, inY, outX, outY, mode };
}

export function isZeroHandle(dx, dy) {
  return Math.abs(dx) < 0.15 && Math.abs(dy) < 0.15;
}

function segToBezierCmd(p1, p2) {
  if (isZeroHandle(p1.outX, p1.outY) && isZeroHandle(p2.inX, p2.inY)) {
    return `L ${f(p2.x)} ${f(p2.y)}`;
  }
  return `C ${f(p1.x + p1.outX)} ${f(p1.y + p1.outY)}, ${f(p2.x + p2.inX)} ${f(p2.y + p2.inY)}, ${f(p2.x)} ${f(p2.y)}`;
}

export function nodesToPath(nodes, closed = true) {
  if (!nodes || nodes.length < 2) return '';
  let d = `M ${f(nodes[0].x)} ${f(nodes[0].y)}`;
  for (let i = 0; i < nodes.length - 1; i++) {
    d += ' ' + segToBezierCmd(nodes[i], nodes[i + 1]);
  }
  if (closed && nodes.length >= 2) {
    d += ' ' + segToBezierCmd(nodes[nodes.length - 1], nodes[0]) + ' Z';
  }
  return d;
}

export function evalCubicMidpoint(p1, p2) {
  const x0 = p1.x, y0 = p1.y;
  const x1 = p1.x + p1.outX, y1 = p1.y + p1.outY;
  const x2 = p2.x + p2.inX, y2 = p2.y + p2.inY;
  const x3 = p2.x, y3 = p2.y;
  return {
    x: 0.125 * x0 + 0.375 * x1 + 0.375 * x2 + 0.125 * x3,
    y: 0.125 * y0 + 0.375 * y1 + 0.375 * y2 + 0.125 * y3
  };
}

export function splitBezierSegment(p1, p2) {
  const P0 = { x: p1.x, y: p1.y };
  const P1 = { x: p1.x + p1.outX, y: p1.y + p1.outY };
  const P2 = { x: p2.x + p2.inX, y: p2.y + p2.inY };
  const P3 = { x: p2.x, y: p2.y };

  const Q0 = { x: (P0.x + P1.x) / 2, y: (P0.y + P1.y) / 2 };
  const Q1 = { x: (P1.x + P2.x) / 2, y: (P1.y + P2.y) / 2 };
  const Q2 = { x: (P2.x + P3.x) / 2, y: (P2.y + P3.y) / 2 };
  const R0 = { x: (Q0.x + Q1.x) / 2, y: (Q0.y + Q1.y) / 2 };
  const R1 = { x: (Q1.x + Q2.x) / 2, y: (Q1.y + Q2.y) / 2 };
  const S = { x: (R0.x + R1.x) / 2, y: (R0.y + R1.y) / 2 };

  if (isZeroHandle(p1.outX, p1.outY) && isZeroHandle(p2.inX, p2.inY)) {
    return {
      left: { ...p1, outX: 0, outY: 0 },
      mid: makeNode(S.x, S.y, 0, 0, 0, 0, 'corner'),
      right: { ...p2, inX: 0, inY: 0 }
    };
  }
  return {
    left: { ...p1, outX: Q0.x - P0.x, outY: Q0.y - P0.y },
    mid: makeNode(S.x, S.y, R0.x - S.x, R0.y - S.y, R1.x - S.x, R1.y - S.y, 'smooth'),
    right: { ...p2, inX: Q2.x - P3.x, inY: Q2.y - P3.y }
  };
}

export function createPrimitiveObject(kind, { cx = 50, cy = 50, r = 22, sides = 5, innerPct = 46 } = {}) {
  if (kind === 'circle') {
    const k = r * 0.55228;
    return {
      kind: 'bezier',
      closed: true,
      nodes: [
        makeNode(cx, cy - r, -k, 0, k, 0, 'smooth'),
        makeNode(cx + r, cy, 0, -k, 0, k, 'smooth'),
        makeNode(cx, cy + r, k, 0, -k, 0, 'smooth'),
        makeNode(cx - r, cy, 0, k, 0, -k, 'smooth')
      ]
    };
  }

  if (kind === 'rect') {
    const l = cx - r, t = cy - r, ri = cx + r, b = cy + r;
    return {
      kind: 'bezier',
      closed: true,
      nodes: [makeNode(l, t), makeNode(ri, t), makeNode(ri, b), makeNode(l, b)]
    };
  }

  if (kind === 'triangle') {
    const pts = [];
    for (let i = 0; i < 3; i++) {
      const a = ((-90 + 120 * i) * Math.PI) / 180;
      pts.push(makeNode(cx + Math.cos(a) * r, cy + Math.sin(a) * r));
    }
    return { kind: 'bezier', closed: true, nodes: pts };
  }

  if (kind === 'polygon') {
    const n = clamp(sides, 3, 12);
    const pts = [];
    for (let i = 0; i < n; i++) {
      const a = ((-90 + (360 / n) * i) * Math.PI) / 180;
      pts.push(makeNode(cx + Math.cos(a) * r, cy + Math.sin(a) * r));
    }
    return { kind: 'bezier', closed: true, nodes: pts };
  }

  // star
  const n = clamp(sides, 3, 12);
  const ir = r * (innerPct / 100);
  const pts = [];
  for (let i = 0; i < n * 2; i++) {
    const rad = i % 2 === 0 ? r : ir;
    const a = ((-90 + (180 / n) * i) * Math.PI) / 180;
    pts.push(makeNode(cx + Math.cos(a) * rad, cy + Math.sin(a) * rad));
  }
  return { kind: 'bezier', closed: true, nodes: pts };
}

export function getObjectPathD(obj) {
  if (!obj) return '';
  if (obj.kind === 'bezier') return nodesToPath(obj.nodes, obj.closed);
  return obj.d || '';
}

export function transformNodes(nodes, fn) {
  return (nodes || []).map((n) => {
    const p = fn(n.x, n.y);
    const pIn = fn(n.x + n.inX, n.y + n.inY);
    const pOut = fn(n.x + n.outX, n.y + n.outY);
    return {
      ...n,
      x: f(p.x),
      y: f(p.y),
      inX: f(pIn.x - p.x),
      inY: f(pIn.y - p.y),
      outX: f(pOut.x - p.x),
      outY: f(pOut.y - p.y)
    };
  });
}

export function transformPathD(dStr, fn) {
  if (!dStr) return '';
  const tokens = dStr.match(/[a-zA-Z]|[-+]?(?:\d*\.\d+|\d+)(?:[eE][-+]?\d+)?/g);
  if (!tokens) return dStr;

  let i = 0;
  let cmd = '';
  let curX = 0, curY = 0, startX = 0, startY = 0;
  const out = [];
  const nextNum = () => parseFloat(tokens[i++]);
  const isNum = () => i < tokens.length && !/^[a-zA-Z]$/.test(tokens[i]);

  while (i < tokens.length) {
    if (/^[a-zA-Z]$/.test(tokens[i])) {
      cmd = tokens[i++];
      if (cmd === 'Z' || cmd === 'z') {
        out.push('Z');
        curX = startX;
        curY = startY;
        continue;
      }
    }

    if (cmd === 'M' || cmd === 'm') {
      const rel = cmd === 'm';
      let first = true;
      while (isNum()) {
        let x = nextNum(), y = nextNum();
        if (rel) { x += curX; y += curY; }
        curX = x; curY = y;
        const p = fn(x, y);
        if (first) {
          startX = x; startY = y;
          out.push(`M ${f(p.x)} ${f(p.y)}`);
          first = false;
          cmd = rel ? 'l' : 'L';
        } else {
          out.push(`L ${f(p.x)} ${f(p.y)}`);
        }
      }
    } else if (cmd === 'L' || cmd === 'l') {
      const rel = cmd === 'l';
      while (isNum()) {
        let x = nextNum(), y = nextNum();
        if (rel) { x += curX; y += curY; }
        curX = x; curY = y;
        const p = fn(x, y);
        out.push(`L ${f(p.x)} ${f(p.y)}`);
      }
    } else if (cmd === 'H' || cmd === 'h') {
      const rel = cmd === 'h';
      while (isNum()) {
        let x = nextNum();
        curX = rel ? curX + x : x;
        const p = fn(curX, curY);
        out.push(`L ${f(p.x)} ${f(p.y)}`);
      }
    } else if (cmd === 'V' || cmd === 'v') {
      const rel = cmd === 'v';
      while (isNum()) {
        let y = nextNum();
        curY = rel ? curY + y : y;
        const p = fn(curX, curY);
        out.push(`L ${f(p.x)} ${f(p.y)}`);
      }
    } else if (cmd === 'Q' || cmd === 'q') {
      const rel = cmd === 'q';
      while (isNum()) {
        let cx = nextNum(), cy = nextNum(), x = nextNum(), y = nextNum();
        if (rel) { cx += curX; cy += curY; x += curX; y += curY; }
        curX = x; curY = y;
        const pc = fn(cx, cy), p = fn(x, y);
        out.push(`Q ${f(pc.x)} ${f(pc.y)} ${f(p.x)} ${f(p.y)}`);
      }
    } else if (cmd === 'C' || cmd === 'c') {
      const rel = cmd === 'c';
      while (isNum()) {
        let c1x = nextNum(), c1y = nextNum(), c2x = nextNum(), c2y = nextNum(), x = nextNum(), y = nextNum();
        if (rel) { c1x += curX; c1y += curY; c2x += curX; c2y += curY; x += curX; y += curY; }
        curX = x; curY = y;
        const p1 = fn(c1x, c1y), p2 = fn(c2x, c2y), p = fn(x, y);
        out.push(`C ${f(p1.x)} ${f(p1.y)}, ${f(p2.x)} ${f(p2.y)}, ${f(p.x)} ${f(p.y)}`);
      }
    } else {
      i++;
    }
  }
  return out.join(' ');
}

export function getObjectBounds(obj) {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  const push = (x, y) => {
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  };

  if (obj.kind === 'bezier' && Array.isArray(obj.nodes) && obj.nodes.length > 0) {
    for (const n of obj.nodes) {
      push(n.x, n.y);
      if (!isZeroHandle(n.inX, n.inY)) push(n.x + n.inX * 0.75, n.y + n.inY * 0.75);
      if (!isZeroHandle(n.outX, n.outY)) push(n.x + n.outX * 0.75, n.y + n.outY * 0.75);
    }
  } else {
    transformPathD(obj.d || '', (x, y) => {
      push(x, y);
      return { x, y };
    });
  }

  if (!Number.isFinite(minX)) {
    return { minX: 40, minY: 40, maxX: 60, maxY: 60, cx: 50, cy: 50, width: 20, height: 20 };
  }
  return {
    minX,
    minY,
    maxX,
    maxY,
    cx: (minX + maxX) / 2,
    cy: (minY + maxY) / 2,
    width: Math.max(2, maxX - minX),
    height: Math.max(2, maxY - minY)
  };
}

export function getGroupBounds(objs) {
  if (!objs || objs.length === 0) {
    return { minX: 0, minY: 0, maxX: 100, maxY: 100, cx: 50, cy: 50, width: 100, height: 100 };
  }
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const o of objs) {
    const b = getObjectBounds(o);
    if (b.minX < minX) minX = b.minX;
    if (b.minY < minY) minY = b.minY;
    if (b.maxX > maxX) maxX = b.maxX;
    if (b.maxY > maxY) maxY = b.maxY;
  }
  return {
    minX,
    minY,
    maxX,
    maxY,
    cx: (minX + maxX) / 2,
    cy: (minY + maxY) / 2,
    width: Math.max(2, maxX - minX),
    height: Math.max(2, maxY - minY)
  };
}

export function transformObject(obj, fn) {
  if (obj.kind === 'bezier') {
    return { ...obj, nodes: transformNodes(obj.nodes, fn) };
  }
  return { ...obj, d: transformPathD(obj.d, fn) };
}
