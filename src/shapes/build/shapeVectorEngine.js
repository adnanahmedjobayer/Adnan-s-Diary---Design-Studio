function f(n) {
  return Number(n.toFixed(4));
}

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

export function makeNode(x, y, inX = 0, inY = 0, outX = 0, outY = 0, mode = 'corner') {
  return { x, y, inX, inY, outX, outY, mode };
}

export function isZeroHandle(dx, dy) {
  return Math.abs(dx) < 0.08 && Math.abs(dy) < 0.08;
}

export function snapHandleVector(dx, dy, stepDeg = 45, threshDeg = 6) {
  const len = Math.hypot(dx, dy);
  if (len < 0.2) return { dx: f(dx), dy: f(dy), snappedDeg: null };
  const deg = (Math.atan2(dy, dx) * 180) / Math.PI;
  const nearest = Math.round(deg / stepDeg) * stepDeg;
  if (Math.abs(deg - nearest) <= threshDeg) {
    const rad = (nearest * Math.PI) / 180;
    return {
      dx: f(Math.cos(rad) * len),
      dy: f(Math.sin(rad) * len),
      snappedDeg: ((nearest % 360) + 360) % 360
    };
  }
  return { dx: f(dx), dy: f(dy), snappedDeg: null };
}

function segToBezierCmd(p1, p2) {
  if (isZeroHandle(p1.outX, p1.outY) && isZeroHandle(p2.inX, p2.inY)) {
    return `L ${f(p2.x)} ${f(p2.y)}`;
  }
  return `C ${f(p1.x + p1.outX)} ${f(p1.y + p1.outY)}, ${f(p2.x + p2.inX)} ${f(p2.y + p2.inY)}, ${f(p2.x)} ${f(p2.y)}`;
}

function cleanContourNodes(nodes, closed = true) {
  if (!Array.isArray(nodes) || nodes.length === 0) return [];
  const out = [];
  for (let i = 0; i < nodes.length; i++) {
    const curr = nodes[i];
    if (!Number.isFinite(curr.x) || !Number.isFinite(curr.y)) continue;
    const prev = out[out.length - 1];
    if (
      prev &&
      Math.hypot(curr.x - prev.x, curr.y - prev.y) < 1e-3 &&
      isZeroHandle(prev.outX, prev.outY) &&
      isZeroHandle(curr.inX, curr.inY)
    ) {
      prev.outX = curr.outX;
      prev.outY = curr.outY;
      continue;
    }
    out.push(curr);
  }
  if (closed && out.length > 2) {
    const first = out[0];
    const last = out[out.length - 1];
    if (
      Math.hypot(last.x - first.x, last.y - first.y) < 1e-3 &&
      isZeroHandle(last.outX, last.outY) &&
      isZeroHandle(first.inX, first.inY)
    ) {
      first.inX = last.inX;
      first.inY = last.inY;
      out.pop();
    }
  }
  return out;
}

export function nodesToPath(nodes, closed = true) {
  const clean = cleanContourNodes(nodes, closed);
  if (clean.length === 0) return '';
  if (clean.length === 1) return `M ${f(clean[0].x)} ${f(clean[0].y)}`;
  let d = `M ${f(clean[0].x)} ${f(clean[0].y)}`;
  for (let i = 0; i < clean.length - 1; i++) {
    d += ' ' + segToBezierCmd(clean[i], clean[i + 1]);
  }
  if (closed && clean.length >= 2) {
    d += ' ' + segToBezierCmd(clean[clean.length - 1], clean[0]) + ' Z';
  }
  return d;
}

export function contoursToPath(contours) {
  if (!Array.isArray(contours) || contours.length === 0) return '';
  return contours
    .map((c) => nodesToPath(c.nodes, c.closed !== false))
    .filter(Boolean)
    .join(' ');
}

export function getObjectContours(obj) {
  if (!obj) return [];
  if (obj.kind === 'bezier') {
    if (Array.isArray(obj.contours) && obj.contours.length > 0) return obj.contours;
    if (Array.isArray(obj.nodes)) return [{ closed: obj.closed !== false, nodes: obj.nodes }];
    return [];
  }
  return obj.d ? pathDToContours(obj.d) : [];
}

function arcToCubicSegments(x0, y0, rxIn, ryIn, xAxisRotDeg, largeArc, sweep, x, y) {
  if (Math.hypot(x - x0, y - y0) < 0.001) return [];
  let rx = Math.abs(rxIn);
  let ry = Math.abs(ryIn);
  if (rx < 0.001 || ry < 0.001) {
    return [{ c1x: x0, c1y: y0, c2x: x, c2y: y, x, y, line: true }];
  }

  const phi = (xAxisRotDeg * Math.PI) / 180;
  const cosPhi = Math.cos(phi);
  const sinPhi = Math.sin(phi);
  const dx2 = (x0 - x) / 2;
  const dy2 = (y0 - y) / 2;
  const x1p = cosPhi * dx2 + sinPhi * dy2;
  const y1p = -sinPhi * dx2 + cosPhi * dy2;

  const lambda = (x1p * x1p) / (rx * rx) + (y1p * y1p) / (ry * ry);
  if (lambda > 1) {
    const s = Math.sqrt(lambda);
    rx *= s;
    ry *= s;
  }

  const rx2 = rx * rx;
  const ry2 = ry * ry;
  const num = Math.max(0, rx2 * ry2 - rx2 * y1p * y1p - ry2 * x1p * x1p);
  const den = rx2 * y1p * y1p + ry2 * x1p * x1p || 1e-9;
  const factor = (largeArc === sweep ? -1 : 1) * Math.sqrt(num / den);

  const cxp = (factor * rx * y1p) / ry;
  const cyp = (-factor * ry * x1p) / rx;
  const cx = cosPhi * cxp - sinPhi * cyp + (x0 + x) / 2;
  const cy = sinPhi * cxp + cosPhi * cyp + (y0 + y) / 2;

  const vecAngle = (ux, uy, vx, vy) => {
    const dot = ux * vx + uy * vy;
    const len = Math.hypot(ux, uy) * Math.hypot(vx, vy) || 1;
    let ang = Math.acos(clamp(dot / len, -1, 1));
    if (ux * vy - uy * vx < 0) ang = -ang;
    return ang;
  };

  const ux = (x1p - cxp) / rx;
  const uy = (y1p - cyp) / ry;
  const vx = (-x1p - cxp) / rx;
  const vy = (-y1p - cyp) / ry;

  const theta1 = vecAngle(1, 0, ux, uy);
  let dTheta = vecAngle(ux, uy, vx, vy);
  if (!sweep && dTheta > 0) dTheta -= Math.PI * 2;
  if (sweep && dTheta < 0) dTheta += Math.PI * 2;

  const segs = Math.max(1, Math.ceil(Math.abs(dTheta) / (Math.PI / 2)));
  const delta = dTheta / segs;
  const alpha = (4 / 3) * Math.tan(delta / 4);

  const out = [];
  for (let s = 0; s < segs; s++) {
    const t1 = theta1 + s * delta;
    const t2 = t1 + delta;
    const cos1 = Math.cos(t1), sin1 = Math.sin(t1);
    const cos2 = Math.cos(t2), sin2 = Math.sin(t2);
    const mapPt = (px, py) => ({
      x: cx + cosPhi * rx * px - sinPhi * ry * py,
      y: cy + sinPhi * rx * px + cosPhi * ry * py
    });
    const cp1 = mapPt(cos1 - alpha * sin1, sin1 + alpha * cos1);
    const cp2 = mapPt(cos2 + alpha * sin2, sin2 - alpha * cos2);
    const ep = s === segs - 1 ? { x, y } : mapPt(cos2, sin2);
    out.push({ c1x: cp1.x, c1y: cp1.y, c2x: cp2.x, c2y: cp2.y, x: ep.x, y: ep.y });
  }
  return out;
}

function classifyNodeMode(n) {
  const zIn = isZeroHandle(n.inX, n.inY);
  const zOut = isZeroHandle(n.outX, n.outY);
  if (zIn && zOut) return 'corner';
  if (!zIn && !zOut) {
    const l1 = Math.hypot(n.inX, n.inY);
    const l2 = Math.hypot(n.outX, n.outY);
    if (l1 > 0.08 && l2 > 0.08) {
      const dot = (n.inX * n.outX + n.inY * n.outY) / (l1 * l2);
      if (dot < -0.97) return 'smooth';
    }
  }
  return 'broken';
}

export function pathDToContours(dStr) {
  if (!dStr || typeof dStr !== 'string') return [];
  const tokens = dStr.match(/[a-zA-Z]|[-+]?(?:\d*\.\d+|\d+)(?:[eE][-+]?\d+)?/g);
  if (!tokens) return [];

  const contours = [];
  let cur = null;
  let i = 0;
  let cmd = '';
  let curX = 0, curY = 0, startX = 0, startY = 0;
  let lastC2x = 0, lastC2y = 0, lastQx = 0, lastQy = 0;
  let prevCmd = '';

  const nextNum = () => parseFloat(tokens[i++]);
  const isNum = () => i < tokens.length && !/^[a-zA-Z]$/.test(tokens[i]);

  const finishContour = (closed) => {
    if (!cur || cur.nodes.length === 0) {
      cur = null;
      return;
    }
    if (closed && cur.nodes.length > 2) {
      const first = cur.nodes[0];
      const last = cur.nodes[cur.nodes.length - 1];
      if (Math.hypot(last.x - first.x, last.y - first.y) < 0.01) {
        if (!isZeroHandle(last.inX, last.inY)) {
          first.inX = last.inX;
          first.inY = last.inY;
        }
        cur.nodes.pop();
      }
    }
    cur.closed = closed;
    cur.nodes = cleanContourNodes(
      cur.nodes.map((n) => ({
        ...n,
        x: f(n.x),
        y: f(n.y),
        inX: f(n.inX),
        inY: f(n.inY),
        outX: f(n.outX),
        outY: f(n.outY),
        mode: classifyNodeMode(n)
      })),
      closed
    );
    if (cur.nodes.length >= 2 || !closed) contours.push(cur);
    cur = null;
  };

  const pushCubic = (c1x, c1y, c2x, c2y, x, y) => {
    if (!cur) cur = { closed: false, nodes: [makeNode(curX, curY)] };
    const prev = cur.nodes[cur.nodes.length - 1];
    prev.outX = c1x - prev.x;
    prev.outY = c1y - prev.y;
    cur.nodes.push(makeNode(x, y, c2x - x, c2y - y, 0, 0, 'broken'));
    curX = x;
    curY = y;
  };

  while (i < tokens.length) {
    if (/^[a-zA-Z]$/.test(tokens[i])) {
      cmd = tokens[i++];
      if (cmd === 'Z' || cmd === 'z') {
        finishContour(true);
        curX = startX;
        curY = startY;
        prevCmd = cmd;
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
        if (first) {
          if (cur) finishContour(false);
          startX = x; startY = y;
          cur = { closed: false, nodes: [makeNode(x, y)] };
          first = false;
          cmd = rel ? 'l' : 'L';
        } else {
          cur.nodes.push(makeNode(x, y));
        }
      }
    } else if (cmd === 'L' || cmd === 'l') {
      const rel = cmd === 'l';
      while (isNum()) {
        let x = nextNum(), y = nextNum();
        if (rel) { x += curX; y += curY; }
        curX = x; curY = y;
        if (!cur) cur = { closed: false, nodes: [makeNode(startX, startY)] };
        cur.nodes.push(makeNode(x, y));
      }
    } else if (cmd === 'H' || cmd === 'h') {
      const rel = cmd === 'h';
      while (isNum()) {
        const x = nextNum();
        curX = rel ? curX + x : x;
        if (!cur) cur = { closed: false, nodes: [makeNode(startX, startY)] };
        cur.nodes.push(makeNode(curX, curY));
      }
    } else if (cmd === 'V' || cmd === 'v') {
      const rel = cmd === 'v';
      while (isNum()) {
        const y = nextNum();
        curY = rel ? curY + y : y;
        if (!cur) cur = { closed: false, nodes: [makeNode(startX, startY)] };
        cur.nodes.push(makeNode(curX, curY));
      }
    } else if (cmd === 'C' || cmd === 'c') {
      const rel = cmd === 'c';
      while (isNum()) {
        let c1x = nextNum(), c1y = nextNum(), c2x = nextNum(), c2y = nextNum(), x = nextNum(), y = nextNum();
        if (rel) { c1x += curX; c1y += curY; c2x += curX; c2y += curY; x += curX; y += curY; }
        lastC2x = c2x; lastC2y = c2y;
        pushCubic(c1x, c1y, c2x, c2y, x, y);
      }
    } else if (cmd === 'S' || cmd === 's') {
      const rel = cmd === 's';
      while (isNum()) {
        let c2x = nextNum(), c2y = nextNum(), x = nextNum(), y = nextNum();
        if (rel) { c2x += curX; c2y += curY; x += curX; y += curY; }
        const hasPrevC = 'CcSs'.includes(prevCmd);
        const c1x = hasPrevC ? 2 * curX - lastC2x : curX;
        const c1y = hasPrevC ? 2 * curY - lastC2y : curY;
        lastC2x = c2x; lastC2y = c2y;
        pushCubic(c1x, c1y, c2x, c2y, x, y);
        prevCmd = cmd;
      }
    } else if (cmd === 'Q' || cmd === 'q') {
      const rel = cmd === 'q';
      while (isNum()) {
        let qx = nextNum(), qy = nextNum(), x = nextNum(), y = nextNum();
        if (rel) { qx += curX; qy += curY; x += curX; y += curY; }
        lastQx = qx; lastQy = qy;
        pushCubic(curX + (2 / 3) * (qx - curX), curY + (2 / 3) * (qy - curY), x + (2 / 3) * (qx - x), y + (2 / 3) * (qy - y), x, y);
      }
    } else if (cmd === 'T' || cmd === 't') {
      const rel = cmd === 't';
      while (isNum()) {
        let x = nextNum(), y = nextNum();
        if (rel) { x += curX; y += curY; }
        const hasPrevQ = 'QqTt'.includes(prevCmd);
        const qx = hasPrevQ ? 2 * curX - lastQx : curX;
        const qy = hasPrevQ ? 2 * curY - lastQy : curY;
        lastQx = qx; lastQy = qy;
        pushCubic(curX + (2 / 3) * (qx - curX), curY + (2 / 3) * (qy - curY), x + (2 / 3) * (qx - x), y + (2 / 3) * (qy - y), x, y);
        prevCmd = cmd;
      }
    } else if (cmd === 'A' || cmd === 'a') {
      const rel = cmd === 'a';
      while (isNum()) {
        const rx = nextNum(), ry = nextNum(), rot = nextNum();
        const largeArc = nextNum() ? 1 : 0;
        const sweep = nextNum() ? 1 : 0;
        let x = nextNum(), y = nextNum();
        if (rel) { x += curX; y += curY; }
        for (const sg of arcToCubicSegments(curX, curY, rx, ry, rot, largeArc, sweep, x, y)) {
          if (sg.line) {
            if (!cur) cur = { closed: false, nodes: [makeNode(curX, curY)] };
            cur.nodes.push(makeNode(sg.x, sg.y));
            curX = sg.x; curY = sg.y;
          } else {
            pushCubic(sg.c1x, sg.c1y, sg.c2x, sg.c2y, sg.x, sg.y);
          }
        }
      }
    } else {
      i++;
    }
    prevCmd = cmd;
  }

  if (cur) finishContour(false);
  return contours;
}

export function evalCubicAt(p1, p2, t) {
  const mt = 1 - t;
  const mt2 = mt * mt;
  const t2 = t * t;
  return {
    x: mt2 * mt * p1.x + 3 * mt2 * t * (p1.x + p1.outX) + 3 * mt * t2 * (p2.x + p2.inX) + t2 * t * p2.x,
    y: mt2 * mt * p1.y + 3 * mt2 * t * (p1.y + p1.outY) + 3 * mt * t2 * (p2.y + p2.inY) + t2 * t * p2.y
  };
}

export function evalCubicMidpoint(p1, p2) {
  return evalCubicAt(p1, p2, 0.5);
}

export function splitBezierSegmentAtT(p1, p2, t = 0.5) {
  const s = clamp(t, 0.02, 0.98);
  const lerp = (a, b) => ({ x: a.x + (b.x - a.x) * s, y: a.y + (b.y - a.y) * s });

  const P0 = { x: p1.x, y: p1.y };
  const P1 = { x: p1.x + p1.outX, y: p1.y + p1.outY };
  const P2 = { x: p2.x + p2.inX, y: p2.y + p2.inY };
  const P3 = { x: p2.x, y: p2.y };

  const Q0 = lerp(P0, P1);
  const Q1 = lerp(P1, P2);
  const Q2 = lerp(P2, P3);
  const R0 = lerp(Q0, Q1);
  const R1 = lerp(Q1, Q2);
  const S = lerp(R0, R1);

  if (isZeroHandle(p1.outX, p1.outY) && isZeroHandle(p2.inX, p2.inY)) {
    return {
      left: { ...p1, outX: 0, outY: 0 },
      mid: makeNode(f(S.x), f(S.y), 0, 0, 0, 0, 'corner'),
      right: { ...p2, inX: 0, inY: 0 }
    };
  }
  return {
    left: { ...p1, outX: f(Q0.x - P0.x), outY: f(Q0.y - P0.y) },
    mid: makeNode(f(S.x), f(S.y), f(R0.x - S.x), f(R0.y - S.y), f(R1.x - S.x), f(R1.y - S.y), 'smooth'),
    right: { ...p2, inX: f(Q2.x - P3.x), inY: f(Q2.y - P3.y) }
  };
}

export function findClosestSegmentPoint(contours, pt, maxDist) {
  if (!Array.isArray(contours) || contours.length === 0) return null;
  let best = null;
  let bestDist = maxDist;

  for (let cIdx = 0; cIdx < contours.length; cIdx++) {
    const contour = contours[cIdx];
    const nodes = contour.nodes || [];
    const segCount = contour.closed !== false ? nodes.length : nodes.length - 1;
    if (segCount <= 0) continue;

    for (let i = 0; i < segCount; i++) {
      const p1 = nodes[i];
      const p2 = nodes[(i + 1) % nodes.length];

      if (isZeroHandle(p1.outX, p1.outY) && isZeroHandle(p2.inX, p2.inY)) {
        const dx = p2.x - p1.x;
        const dy = p2.y - p1.y;
        const lenSq = dx * dx + dy * dy;
        if (lenSq < 1e-6) continue;
        const t = clamp(((pt.x - p1.x) * dx + (pt.y - p1.y) * dy) / lenSq, 0.04, 0.96);
        const px = p1.x + dx * t;
        const py = p1.y + dy * t;
        const dist = Math.hypot(px - pt.x, py - pt.y);
        if (dist < bestDist) {
          bestDist = dist;
          best = { cIdx, segIdx: i, t, x: px, y: py, dist };
        }
      } else {
        let bestT = 0.5;
        let localMin = Infinity;
        const steps = 16;
        for (let k = 1; k < steps; k++) {
          const t = k / steps;
          const q = evalCubicAt(p1, p2, t);
          const d = Math.hypot(q.x - pt.x, q.y - pt.y);
          if (d < localMin) { localMin = d; bestT = t; }
        }
        let span = 1 / steps;
        for (let r = 0; r < 5; r++) {
          const tL = clamp(bestT - span * 0.5, 0.03, 0.97);
          const tR = clamp(bestT + span * 0.5, 0.03, 0.97);
          const qL = evalCubicAt(p1, p2, tL);
          const qR = evalCubicAt(p1, p2, tR);
          const dL = Math.hypot(qL.x - pt.x, qL.y - pt.y);
          const dR = Math.hypot(qR.x - pt.x, qR.y - pt.y);
          if (dL < localMin) { localMin = dL; bestT = tL; }
          if (dR < localMin) { localMin = dR; bestT = tR; }
          span *= 0.5;
        }
        if (localMin < bestDist) {
          const q = evalCubicAt(p1, p2, bestT);
          bestDist = localMin;
          best = { cIdx, segIdx: i, t: bestT, x: q.x, y: q.y, dist: localMin };
        }
      }
    }
  }
  return best;
}

export function computeSmoothHandlesForNode(nodes, idx, closed = true) {
  const n = nodes.length;
  const curr = nodes[idx];
  if (!curr || n < 2) return curr;

  const prev = idx > 0 ? nodes[idx - 1] : closed ? nodes[n - 1] : null;
  const next = idx < n - 1 ? nodes[idx + 1] : closed ? nodes[0] : null;

  if (!isZeroHandle(curr.inX, curr.inY) && !isZeroHandle(curr.outX, curr.outY)) {
    const lIn = Math.hypot(curr.inX, curr.inY);
    const lOut = Math.hypot(curr.outX, curr.outY);
    const dx = curr.outX - curr.inX;
    const dy = curr.outY - curr.inY;
    const len = Math.hypot(dx, dy) || 1;
    return {
      ...curr,
      inX: f(-(dx / len) * lIn),
      inY: f(-(dy / len) * lIn),
      outX: f((dx / len) * lOut),
      outY: f((dy / len) * lOut),
      mode: 'smooth'
    };
  }

  if (prev && next) {
    let tx = next.x - prev.x;
    let ty = next.y - prev.y;
    let tLen = Math.hypot(tx, ty);
    if (tLen < 0.001) { tx = 1; ty = 0; tLen = 1; }
    tx /= tLen;
    ty /= tLen;
    const dIn = Math.max(2, Math.hypot(curr.x - prev.x, curr.y - prev.y) * 0.28);
    const dOut = Math.max(2, Math.hypot(next.x - curr.x, next.y - curr.y) * 0.28);
    return { ...curr, inX: f(-tx * dIn), inY: f(-ty * dIn), outX: f(tx * dOut), outY: f(ty * dOut), mode: 'smooth' };
  }

  const neighbor = next || prev;
  const dir = next ? 1 : -1;
  const dx = (neighbor.x - curr.x) * 0.28 * dir;
  const dy = (neighbor.y - curr.y) * 0.28 * dir;
  return { ...curr, inX: f(-dx), inY: f(-dy), outX: f(dx), outY: f(dy), mode: 'smooth' };
}

export function roundCornerNode(nodes, idx, closed = true, radius = 4) {
  if (!nodes || nodes.length < 3 || radius < 0.3) return nodes;
  if (!closed && (idx === 0 || idx === nodes.length - 1)) return nodes;

  const n = nodes.length;
  const curr = nodes[idx];
  const prev = nodes[(idx - 1 + n) % n];
  const next = nodes[(idx + 1) % n];

  const v1x = prev.x - curr.x, v1y = prev.y - curr.y;
  const v2x = next.x - curr.x, v2y = next.y - curr.y;
  const l1 = Math.hypot(v1x, v1y);
  const l2 = Math.hypot(v2x, v2y);
  if (l1 < 0.5 || l2 < 0.5) return nodes;

  const d = Math.min(radius, l1 * 0.45, l2 * 0.45);
  if (d < 0.3) return nodes;

  const ax = curr.x + (v1x / l1) * d;
  const ay = curr.y + (v1y / l1) * d;
  const bx = curr.x + (v2x / l2) * d;
  const by = curr.y + (v2y / l2) * d;
  const k = 0.55228;

  const out = [...nodes];
  out.splice(
    idx,
    1,
    makeNode(f(ax), f(ay), 0, 0, f((curr.x - ax) * k), f((curr.y - ay) * k), 'broken'),
    makeNode(f(bx), f(by), f((curr.x - bx) * k), f((curr.y - by) * k), 0, 0, 'broken')
  );
  return out;
}

export function roundAllCornersObject(obj, radius = 3.5) {
  const contours = getObjectContours(obj);
  if (contours.length === 0 || radius < 0.3) return obj;

  const nextContours = contours.map((c) => {
    const nodes = c.nodes || [];
    const n = nodes.length;
    const closed = c.closed !== false;
    if (n < 3) return c;

    const outNodes = [];
    for (let i = 0; i < n; i++) {
      const curr = nodes[i];
      const isEnd = !closed && (i === 0 || i === n - 1);
      const isSharp = isZeroHandle(curr.inX, curr.inY) && isZeroHandle(curr.outX, curr.outY);
      if (isEnd || !isSharp) { outNodes.push(curr); continue; }

      const prev = nodes[(i - 1 + n) % n];
      const next = nodes[(i + 1) % n];
      const v1x = prev.x - curr.x, v1y = prev.y - curr.y;
      const v2x = next.x - curr.x, v2y = next.y - curr.y;
      const l1 = Math.hypot(v1x, v1y);
      const l2 = Math.hypot(v2x, v2y);
      const d = Math.min(radius, l1 * 0.44, l2 * 0.44);
      if (d < 0.3 || l1 < 0.5 || l2 < 0.5) { outNodes.push(curr); continue; }

      const ax = curr.x + (v1x / l1) * d;
      const ay = curr.y + (v1y / l1) * d;
      const bx = curr.x + (v2x / l2) * d;
      const by = curr.y + (v2y / l2) * d;
      const k = 0.55228;
      outNodes.push(
        makeNode(f(ax), f(ay), 0, 0, f((curr.x - ax) * k), f((curr.y - ay) * k), 'broken'),
        makeNode(f(bx), f(by), f((curr.x - bx) * k), f((curr.y - by) * k), 0, 0, 'broken')
      );
    }
    return { closed, nodes: outNodes };
  });

  const clean = { ...obj };
  delete clean.nodes; delete clean.closed; delete clean.d;
  return { ...clean, kind: 'bezier', contours: nextContours };
}

export function joinOpenContoursObject(obj) {
  const contours = getObjectContours(obj);
  if (contours.length === 0) return obj;

  const closedList = contours.filter((c) => c.closed !== false);
  const openList = contours.filter((c) => c.closed === false && (c.nodes?.length || 0) >= 2);
  if (openList.length === 0) return obj;

  let nextOpen = [];
  if (openList.length === 1) {
    const nodes = [...openList[0].nodes];
    const first = nodes[0];
    const last = nodes[nodes.length - 1];
    if (nodes.length >= 3 && Math.hypot(last.x - first.x, last.y - first.y) < 1.8) {
      nodes[0] = { ...first, inX: last.inX, inY: last.inY, mode: classifyNodeMode({ ...first, inX: last.inX, inY: last.inY }) };
      nodes.pop();
    }
    closedList.push({ closed: true, nodes });
  } else {
    let acc = [...openList[0].nodes];
    for (let k = 1; k < openList.length; k++) {
      const b = openList[k].nodes;
      const accEnd = acc[acc.length - 1];
      const dStart = Math.hypot(accEnd.x - b[0].x, accEnd.y - b[0].y);
      const dEnd = Math.hypot(accEnd.x - b[b.length - 1].x, accEnd.y - b[b.length - 1].y);
      const addSeq = dEnd < dStart
        ? [...b].reverse().map((nd) => ({ ...nd, inX: nd.outX, inY: nd.outY, outX: nd.inX, outY: nd.inY }))
        : b;
      const head = addSeq[0];
      if (Math.hypot(accEnd.x - head.x, accEnd.y - head.y) < 1.8) {
        acc[acc.length - 1] = { ...accEnd, outX: head.outX, outY: head.outY, mode: 'broken' };
        acc = [...acc, ...addSeq.slice(1)];
      } else {
        acc = [...acc, ...addSeq];
      }
    }
    nextOpen = [{ closed: false, nodes: acc }];
  }

  const clean = { ...obj };
  delete clean.nodes; delete clean.closed; delete clean.d;
  return {
    ...clean,
    kind: 'bezier',
    contours: [...closedList, ...nextOpen],
    fillOpacity: nextOpen.length === 0 && (obj.fillOpacity ?? 0) === 0 ? 0.85 : obj.fillOpacity
  };
}

export function combineObjectsToCompound(objs, uidFn) {
  if (!objs || objs.length < 2) return objs?.[0] || null;
  const allContours = [];
  for (const o of objs) allContours.push(...getObjectContours(o));
  if (allContours.length === 0) return objs[0];
  const base = { ...objs[0] };
  delete base.nodes; delete base.closed; delete base.d;
  return {
    ...base,
    id: uidFn ? uidFn() : `cmp_${Date.now().toString(36)}`,
    name: 'Compound Shape',
    kind: 'bezier',
    contours: allContours,
    fillRule: 'evenodd'
  };
}

export function createPrimitiveObject(kind, { cx = 50, cy = 50, r = 22, sides = 5, innerPct = 46, cornerRadius = 0 } = {}) {
  const wrap = (contours) => ({ kind: 'bezier', contours });

  if (kind === 'circle') {
    const k = r * 0.55228;
    return wrap([{
      closed: true,
      nodes: [
        makeNode(cx, cy - r, -k, 0, k, 0, 'smooth'),
        makeNode(cx + r, cy, 0, -k, 0, k, 'smooth'),
        makeNode(cx, cy + r, k, 0, -k, 0, 'smooth'),
        makeNode(cx - r, cy, 0, k, 0, -k, 'smooth')
      ]
    }]);
  }
  if (kind === 'ring') {
    const ir = (r * clamp(innerPct, 18, 82)) / 100;
    const kO = r * 0.55228, kI = ir * 0.55228;
    return wrap([
      { closed: true, nodes: [makeNode(cx, cy - r, -kO, 0, kO, 0, 'smooth'), makeNode(cx + r, cy, 0, -kO, 0, kO, 'smooth'), makeNode(cx, cy + r, kO, 0, -kO, 0, 'smooth'), makeNode(cx - r, cy, 0, kO, 0, -kO, 'smooth')] },
      { closed: true, nodes: [makeNode(cx, cy - ir, kI, 0, -kI, 0, 'smooth'), makeNode(cx - ir, cy, 0, -kI, 0, kI, 'smooth'), makeNode(cx, cy + ir, -kI, 0, kI, 0, 'smooth'), makeNode(cx + ir, cy, 0, kI, 0, -kI, 'smooth')] }
    ]);
  }
  if (kind === 'rect') {
    const l = cx - r, t = cy - r, ri = cx + r, b = cy + r;
    const cr = clamp(cornerRadius, 0, r * 0.95);
    if (cr < 0.4) return wrap([{ closed: true, nodes: [makeNode(l, t), makeNode(ri, t), makeNode(ri, b), makeNode(l, b)] }]);
    const k = cr * 0.55228;
    return wrap([{
      closed: true,
      nodes: [
        makeNode(l + cr, t, -k, 0, 0, 0, 'broken'), makeNode(ri - cr, t, 0, 0, k, 0, 'broken'),
        makeNode(ri, t + cr, 0, -k, 0, 0, 'broken'), makeNode(ri, b - cr, 0, 0, 0, k, 'broken'),
        makeNode(ri - cr, b, k, 0, 0, 0, 'broken'), makeNode(l + cr, b, 0, 0, -k, 0, 'broken'),
        makeNode(l, b - cr, 0, k, 0, 0, 'broken'), makeNode(l, t + cr, 0, 0, 0, -k, 'broken')
      ]
    }]);
  }
  if (kind === 'capsule') {
    const w = r * 1.15, h = r * 0.58, k = h * 0.55228, lx = cx - (w - h), rx = cx + (w - h);
    return wrap([{
      closed: true,
      nodes: [
        makeNode(lx, cy - h, -k, 0, 0, 0, 'broken'), makeNode(rx, cy - h, 0, 0, k, 0, 'broken'),
        makeNode(rx + h, cy, 0, -k, 0, k, 'smooth'), makeNode(rx, cy + h, k, 0, 0, 0, 'broken'),
        makeNode(lx, cy + h, 0, 0, -k, 0, 'broken'), makeNode(lx - h, cy, 0, k, 0, -k, 'smooth')
      ]
    }]);
  }
  if (kind === 'heart') {
    const s = r / 38;
    return wrap([{
      closed: true,
      nodes: [
        makeNode(cx, cy - 16 * s, -10 * s, -22 * s, 10 * s, -22 * s, 'broken'),
        makeNode(cx + 38 * s, cy - 12 * s, 0, -24 * s, 0, 18 * s, 'smooth'),
        makeNode(cx, cy + 36 * s, 22 * s, -14 * s, -22 * s, -14 * s, 'broken'),
        makeNode(cx - 38 * s, cy - 12 * s, 0, 18 * s, 0, -24 * s, 'smooth')
      ]
    }]);
  }
  if (kind === 'arrow') {
    const w = r * 1.1, shaftH = r * 0.36, headH = r * 0.85, headX = cx + r * 0.15;
    return wrap([{
      closed: true,
      nodes: [
        makeNode(cx - w, cy - shaftH), makeNode(headX, cy - shaftH), makeNode(headX, cy - headH),
        makeNode(cx + w, cy), makeNode(headX, cy + headH), makeNode(headX, cy + shaftH), makeNode(cx - w, cy + shaftH)
      ]
    }]);
  }
  if (kind === 'arch') {
    return wrap([{
      closed: true,
      nodes: [
        makeNode(cx + 0.35 * r, cy - 0.9 * r, -0.35 * r, 0.15 * r, -0.7 * r, 0.1 * r, 'broken'),
        makeNode(cx - 0.95 * r, cy, 0, -0.55 * r, 0, 0.55 * r, 'smooth'),
        makeNode(cx + 0.35 * r, cy + 0.9 * r, -0.7 * r, -0.1 * r, -0.35 * r, -0.15 * r, 'broken'),
        makeNode(cx - 0.15 * r, cy, 0, 0.45 * r, 0, -0.45 * r, 'smooth')
      ]
    }]);
  }
  if (kind === 'triangle') {
    const pts = [];
    for (let i = 0; i < 3; i++) {
      const a = ((-90 + 120 * i) * Math.PI) / 180;
      pts.push(makeNode(f(cx + Math.cos(a) * r), f(cy + Math.sin(a) * r)));
    }
    return wrap([{ closed: true, nodes: pts }]);
  }
  if (kind === 'polygon') {
    const n = clamp(sides, 3, 12), pts = [];
    for (let i = 0; i < n; i++) {
      const a = ((-90 + (360 / n) * i) * Math.PI) / 180;
      pts.push(makeNode(f(cx + Math.cos(a) * r), f(cy + Math.sin(a) * r)));
    }
    return wrap([{ closed: true, nodes: pts }]);
  }

  const n = clamp(sides, 3, 12);
  const ir = r * (clamp(innerPct, 15, 85) / 100);
  const pts = [];
  for (let i = 0; i < n * 2; i++) {
    const rad = i % 2 === 0 ? r : ir;
    const a = ((-90 + (180 / n) * i) * Math.PI) / 180;
    pts.push(makeNode(f(cx + Math.cos(a) * rad), f(cy + Math.sin(a) * rad)));
  }
  return wrap([{ closed: true, nodes: pts }]);
}

export function getObjectPathD(obj) {
  if (!obj) return '';
  if (obj.kind === 'bezier') {
    if (Array.isArray(obj.contours) && obj.contours.length > 0) return contoursToPath(obj.contours);
    return nodesToPath(obj.nodes, obj.closed !== false);
  }
  return obj.d || '';
}

export function transformNodes(nodes, fn) {
  return (nodes || []).map((n) => {
    const p = fn(n.x, n.y);
    const pIn = fn(n.x + n.inX, n.y + n.inY);
    const pOut = fn(n.x + n.outX, n.y + n.outY);
    return { ...n, x: f(p.x), y: f(p.y), inX: f(pIn.x - p.x), inY: f(pIn.y - p.y), outX: f(pOut.x - p.x), outY: f(pOut.y - p.y) };
  });
}

function solveCubicExtrema1D(p0, p1, p2, p3, pushVal) {
  pushVal(p0);
  pushVal(p3);
  const a = -p0 + 3 * p1 - 3 * p2 + p3;
  const b = 2 * (p0 - 2 * p1 + p2);
  const c = p1 - p0;
  const evalAt = (t) => {
    if (t <= 0 || t >= 1) return;
    const mt = 1 - t;
    pushVal(mt * mt * mt * p0 + 3 * mt * mt * t * p1 + 3 * mt * t * t * p2 + t * t * t * p3);
  };
  if (Math.abs(a) < 1e-9) {
    if (Math.abs(b) > 1e-9) evalAt(-c / b);
    return;
  }
  const disc = b * b - 4 * a * c;
  if (disc < 0) return;
  const sq = Math.sqrt(disc);
  evalAt((-b + sq) / (2 * a));
  evalAt((-b - sq) / (2 * a));
}

export function getObjectBounds(obj) {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  const pushX = (x) => { if (x < minX) minX = x; if (x > maxX) maxX = x; };
  const pushY = (y) => { if (y < minY) minY = y; if (y > maxY) maxY = y; };

  for (const c of getObjectContours(obj)) {
    const nodes = c.nodes || [];
    if (nodes.length === 0) continue;
    if (nodes.length === 1) { pushX(nodes[0].x); pushY(nodes[0].y); continue; }
    const segCount = c.closed !== false ? nodes.length : nodes.length - 1;
    for (let i = 0; i < segCount; i++) {
      const p1 = nodes[i], p2 = nodes[(i + 1) % nodes.length];
      if (isZeroHandle(p1.outX, p1.outY) && isZeroHandle(p2.inX, p2.inY)) {
        pushX(p1.x); pushX(p2.x); pushY(p1.y); pushY(p2.y);
      } else {
        solveCubicExtrema1D(p1.x, p1.x + p1.outX, p2.x + p2.inX, p2.x, pushX);
        solveCubicExtrema1D(p1.y, p1.y + p1.outY, p2.y + p2.inY, p2.y, pushY);
      }
    }
  }

  if (!Number.isFinite(minX)) {
    return { minX: 40, minY: 40, maxX: 60, maxY: 60, cx: 50, cy: 50, width: 20, height: 20 };
  }
  return {
    minX, minY, maxX, maxY,
    cx: (minX + maxX) / 2,
    cy: (minY + maxY) / 2,
    width: Math.max(0.5, maxX - minX),
    height: Math.max(0.5, maxY - minY)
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
    minX, minY, maxX, maxY,
    cx: (minX + maxX) / 2,
    cy: (minY + maxY) / 2,
    width: Math.max(0.5, maxX - minX),
    height: Math.max(0.5, maxY - minY)
  };
}

export function transformObject(obj, fn) {
  if (obj.kind === 'bezier') {
    if (Array.isArray(obj.contours) && obj.contours.length > 0) {
      return { ...obj, contours: obj.contours.map((c) => ({ ...c, nodes: transformNodes(c.nodes, fn) })) };
    }
    return { ...obj, nodes: transformNodes(obj.nodes, fn) };
  }
  const contours = pathDToContours(obj.d || '');
  if (contours.length > 0) {
    return { ...obj, kind: 'bezier', contours: contours.map((c) => ({ ...c, nodes: transformNodes(c.nodes, fn) })) };
  }
  return obj;
}

export function normalizeObjectsToViewBox(objs, pad = 6) {
  if (!objs || objs.length === 0) return { objects: [], scale: 1 };
  const b = getGroupBounds(objs);
  const scale = (100 - pad * 2) / Math.max(b.width, b.height, 1);
  const fn = (x, y) => ({ x: 50 + (x - b.cx) * scale, y: 50 + (y - b.cy) * scale });
  return {
    scale,
    objects: objs.map((o) => ({
      ...transformObject(o, fn),
      strokeWidth: o.strokeWidth ? Number(Math.max(0.4, Math.min(8, o.strokeWidth * scale)).toFixed(2)) : 0
    }))
  };
}
