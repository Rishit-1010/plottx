/* ==========================================================================
   PLOTTX · wb-draw.js
   Whiteboard drawing layer (no UI, no events):
     • shape geometry for every Geometry → Shapes entry (2D + 3D) as polylines
     • item renderers (pen, shape, text, image, ruler, protractor, compass)
     • bounding boxes, translation, resampling, stroke smoothing
     • smart-ink recognition (line / circle / ellipse / rectangle / polygon)
     • instrument edges used to snap pen strokes
   World units are CSS pixels at zoom 1.  1 cm = 37.795 px.
   ========================================================================== */
(function () {
  'use strict';
  const PX = (window.PX = window.PX || {});
  const D = (PX.draw = {});
  const CM = (D.CM = 37.795);
  const TAU = Math.PI * 2;

  /* ======================= shape geometry ======================= */
  /** Shape grid, in the same order as Desktop - 8.pdf (3 rows × 7 columns). */
  D.SHAPES = [
    'line', 'dline', 'square', 'rect', 'circle', 'triangle', 'pentagon',
    'arrow', 'darrow', 'rtrap', 'trapezoid', 'ellipse', 'rtri', 'hexagon',
    'parallelogram', 'diamond', 'cube', 'cuboid', 'prism', 'pyramid', 'cylinder',
  ];
  D.SHAPE_NAMES = { line: 'Line', dline: 'Dashed line', square: 'Square', rect: 'Rectangle', circle: 'Circle', triangle: 'Triangle', pentagon: 'Pentagon', arrow: 'Arrow', darrow: 'Dashed arrow', rtrap: 'Right trapezoid', trapezoid: 'Trapezoid', ellipse: 'Ellipse', rtri: 'Right triangle', hexagon: 'Hexagon', parallelogram: 'Parallelogram', diamond: 'Rhombus', cube: 'Cube', cuboid: 'Cuboid', prism: 'Triangular prism', pyramid: 'Pyramid', cylinder: 'Cylinder' };

  const ellipsePts = (cx, cy, rx, ry, a0 = 0, a1 = TAU, n = 72) => {
    const out = [];
    for (let i = 0; i <= n; i++) { const a = a0 + ((a1 - a0) * i) / n; out.push([cx + rx * Math.cos(a), cy + ry * Math.sin(a)]); }
    return out;
  };
  const ngon = (x, y, w, h, n, start = -Math.PI / 2) => Array.from({ length: n }, (_, i) => [x + w / 2 + (w / 2) * Math.cos(start + (TAU * i) / n), y + h / 2 + (h / 2) * Math.sin(start + (TAU * i) / n)]);

  /**
   * Returns polylines [{pts, close, dash, arrow}] for a shape inside the box x,y,w,h.
   * For 'line'-like kinds the caller passes the two end points via (x1,y1,x2,y2).
   */
  D.geom = function (kind, it) {
    const { x1, y1, x2, y2 } = it;
    if (kind === 'line' || kind === 'dline' || kind === 'arrow' || kind === 'darrow') {
      return [{ pts: [[x1, y1], [x2, y2]], dash: kind[0] === 'd', arrow: kind.endsWith('arrow') }];
    }
    let x = Math.min(x1, x2), y = Math.min(y1, y2), w = Math.abs(x2 - x1), h = Math.abs(y2 - y1);
    if (kind === 'square' || kind === 'circle') {                      // keep equal sides, grow away from the start corner
      const s = Math.max(w, h);
      x = x2 < x1 ? x1 - s : x1; y = y2 < y1 ? y1 - s : y1; w = h = s;
    }
    const P = (pts, close = true, dash = false) => ({ pts, close, dash });
    switch (kind) {
      case 'square': case 'rect': return [P([[x, y], [x + w, y], [x + w, y + h], [x, y + h]])];
      case 'circle': case 'ellipse': return [P(ellipsePts(x + w / 2, y + h / 2, w / 2, h / 2), true)];
      case 'triangle': return [P([[x + w / 2, y], [x + w, y + h], [x, y + h]])];
      case 'rtri': return [P([[x, y], [x, y + h], [x + w, y + h]])];
      case 'pentagon': return [P(ngon(x, y, w, h, 5))];
      case 'hexagon': return [P(ngon(x, y, w, h, 6, 0))];
      case 'rtrap': return [P([[x, y], [x + w * 0.7, y], [x + w, y + h], [x, y + h]])];
      case 'trapezoid': return [P([[x + w * 0.2, y], [x + w * 0.8, y], [x + w, y + h], [x, y + h]])];
      case 'parallelogram': return [P([[x + w * 0.25, y], [x + w, y], [x + w * 0.75, y + h], [x, y + h]])];
      case 'diamond': return [P([[x + w / 2, y], [x + w, y + h / 2], [x + w / 2, y + h], [x, y + h / 2]])];
      case 'cube': case 'cuboid': {
        const m = Math.min(w, h), dep = m * 0.3;
        let fw = w - dep, fh = h - dep;
        if (kind === 'cube') { fw = fh = m - dep; }
        const fx = x, fy = y + dep;                                   // front face top-left
        const F = [[fx, fy], [fx + fw, fy], [fx + fw, fy + fh], [fx, fy + fh]];
        const B = F.map((p) => [p[0] + dep, p[1] - dep]);
        return [
          P(F), P([F[0], F[1], B[1], B[0]]), P([F[1], B[1], B[2], F[2]]),
          P([F[3], B[3]], false, true), P([B[3], B[2]], false, true), P([B[3], B[0]], false, true),
        ];
      }
      case 'prism': {
        const dep = Math.min(w, h) * 0.3, fw = w - dep, fh = h - dep;
        const F = [[x, y + h], [x + fw, y + h], [x + fw / 2, y + dep]];
        const B = F.map((p) => [p[0] + dep, p[1] - dep]);
        return [
          P(F), P([F[1], B[1], B[2], F[2]]), P([F[2], B[2]], false),
          P([F[0], B[0]], false, true), P([B[0], B[1]], false, true), P([B[0], B[2]], false, true),
        ];
      }
      case 'pyramid': {
        const dep = Math.min(w, h) * 0.28, bw = w - dep;
        const A = [x, y + h], Bp = [x + bw, y + h], C = [x + bw + dep, y + h - dep], Dp = [x + dep, y + h - dep];
        const apex = [(A[0] + C[0]) / 2, y];
        return [
          P([A, Bp, C], false), P([apex, A], false), P([apex, Bp], false), P([apex, C], false),
          P([A, Dp], false, true), P([Dp, C], false, true), P([apex, Dp], false, true),
        ];
      }
      case 'cylinder': {
        const ry = Math.max(4, h * 0.14), rx = w / 2, cx = x + rx;
        return [
          P(ellipsePts(cx, y + ry, rx, ry), true),
          P([[x, y + ry], [x, y + h - ry]], false), P([[x + w, y + ry], [x + w, y + h - ry]], false),
          P(ellipsePts(cx, y + h - ry, rx, ry, 0, Math.PI, 40), false),
          P(ellipsePts(cx, y + h - ry, rx, ry, Math.PI, TAU, 40), false, true),
        ];
      }
    }
    return [];
  };

  /** Small SVG preview for the shape grid (uses the same geometry as the canvas). */
  D.shapeIcon = function (kind) {
    const s = 16, pad = 1.5;
    const it = kind === 'line' || kind === 'dline' || kind === 'arrow' || kind === 'darrow'
      ? (kind.endsWith('arrow') ? { x1: pad + 1, y1: s - pad - 1, x2: s - pad, y2: pad + 1 } : { x1: pad + 1, y1: s - pad - 1, x2: s - pad - 1, y2: pad + 1 })
      : { x1: pad, y1: pad, x2: s - pad, y2: s - pad };
    let body = '';
    D.geom(kind, it).forEach((g) => {
      const d = g.pts.map((p, i) => (i ? 'L' : 'M') + p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join('') + (g.close ? 'Z' : '');
      body += `<path d="${d}" ${g.dash ? 'stroke-dasharray="1.6 1.6"' : ''}/>`;
      if (g.arrow) { const [a, b] = g.pts, ang = Math.atan2(b[1] - a[1], b[0] - a[0]); const h = 4; body += `<path d="M${b[0] - h * Math.cos(ang - 0.5)} ${b[1] - h * Math.sin(ang - 0.5)}L${b[0]} ${b[1]}L${b[0] - h * Math.cos(ang + 0.5)} ${b[1] - h * Math.sin(ang + 0.5)}"/>`; }
    });
    return `<svg viewBox="0 0 ${s} ${s}" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.1" stroke-linejoin="round" stroke-linecap="round">${body}</svg>`;
  };

  /* ======================= text measuring ======================= */
  const mctx = document.createElement('canvas').getContext('2d');
  D.fontOf = (it) => `${it.i ? 'italic ' : ''}${it.b ? '700 ' : '500 '}${it.size * 2}px "${it.font}", Quicksand, sans-serif`;
  D.measure = function (it) {
    mctx.font = D.fontOf(it);
    const lines = (it.text || '').split('\n'), lh = it.size * 2 * 1.3;
    let w = 0; lines.forEach((l) => { w = Math.max(w, mctx.measureText(l).width); });
    it._w = Math.max(w, 8); it._h = lh * lines.length; it._lh = lh; it._lines = lines;
  };

  /* ======================= item bounding boxes / translate ======================= */
  const instMat = (it) => ({ c: Math.cos(it.a), s: Math.sin(it.a) });
  D.toWorld = (it, lx, ly) => { const m = instMat(it); return [it.x + lx * m.c - ly * m.s, it.y + lx * m.s + ly * m.c]; };
  D.toLocal = (it, wx, wy) => { const m = instMat(it), dx = wx - it.x, dy = wy - it.y; return [dx * m.c + dy * m.s, -dx * m.s + dy * m.c]; };
  D.RULER = { len: 12 * CM, h: 58 };
  D.PROT = { r: 170 };

  D.bbox = function (it) {
    const fromPts = (pts, pad) => {
      let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
      pts.forEach((p) => { x0 = Math.min(x0, p[0]); y0 = Math.min(y0, p[1]); x1 = Math.max(x1, p[0]); y1 = Math.max(y1, p[1]); });
      return { x: x0 - pad, y: y0 - pad, w: x1 - x0 + 2 * pad, h: y1 - y0 + 2 * pad };
    };
    switch (it.t) {
      case 'pen': { const pts = []; for (let i = 0; i < it.pts.length; i += 2) pts.push([it.pts[i], it.pts[i + 1]]); return fromPts(pts, it.size / 2 + 2); }
      case 'shape': {
        if (it.kind === 'poly') return fromPts(it.pts, 3);
        const pts = []; D.geom(it.kind, it).forEach((g) => pts.push(...g.pts)); return fromPts(pts, 3);
      }
      case 'text': if (it._w == null) D.measure(it); return { x: it.x, y: it.y, w: it._w, h: it._h };
      case 'img': return { x: it.x, y: it.y, w: it.w, h: it.h };
      case 'ruler': { const { len, h } = D.RULER; return fromPts([D.toWorld(it, 0, 0), D.toWorld(it, len, 0), D.toWorld(it, len, h), D.toWorld(it, 0, h)], 2); }
      case 'protractor': { const r = D.PROT.r; return fromPts([D.toWorld(it, -r, 0), D.toWorld(it, r, 0), D.toWorld(it, 0, -r), D.toWorld(it, r, 14), D.toWorld(it, -r, 14)], 2); }
      case 'compass': { const p = [it.x + it.r * Math.cos(it.a), it.y + it.r * Math.sin(it.a)]; const hg = D.compassHinge(it); return fromPts([[it.x, it.y], p, hg], 14); }
    }
    return { x: 0, y: 0, w: 0, h: 0 };
  };
  D.translate = function (it, dx, dy) {
    switch (it.t) {
      case 'pen': for (let i = 0; i < it.pts.length; i += 2) { it.pts[i] += dx; it.pts[i + 1] += dy; } break;
      case 'shape': if (it.kind === 'poly') it.pts.forEach((p) => { p[0] += dx; p[1] += dy; }); else { it.x1 += dx; it.x2 += dx; it.y1 += dy; it.y2 += dy; } break;
      default: it.x += dx; it.y += dy;
    }
  };

  /* ======================= strokes ======================= */
  /** Insert points so consecutive samples are never farther apart than `step`. */
  D.resample = function (pts, step) {
    const out = [pts[0], pts[1]];
    for (let i = 2; i < pts.length; i += 2) {
      const px = out[out.length - 2], py = out[out.length - 1], dx = pts[i] - px, dy = pts[i + 1] - py, d = Math.hypot(dx, dy);
      const n = Math.floor(d / step);
      for (let k = 1; k <= n; k++) out.push(px + (dx * k) / (n + 1), py + (dy * k) / (n + 1));
      out.push(pts[i], pts[i + 1]);
    }
    return out;
  };
  /** Light moving-average smoothing that keeps both end points. */
  D.smooth = function (pts, passes = 2) {
    let a = pts.slice();
    for (let p = 0; p < passes; p++) {
      const b = a.slice();
      for (let i = 2; i < a.length - 2; i += 2) { b[i] = (a[i - 2] + a[i] * 2 + a[i + 2]) / 4; b[i + 1] = (a[i - 1] + a[i + 1] * 2 + a[i + 3]) / 4; }
      a = b;
    }
    return a;
  };
  function drawStroke(ctx, it) {
    const p = it.pts, n = p.length / 2;
    ctx.strokeStyle = it.color; ctx.fillStyle = it.color; ctx.lineWidth = it.size; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    if (n === 1) { ctx.beginPath(); ctx.arc(p[0], p[1], it.size / 2, 0, TAU); ctx.fill(); return; }
    ctx.beginPath(); ctx.moveTo(p[0], p[1]);
    if (n === 2) ctx.lineTo(p[2], p[3]);
    else {
      for (let i = 1; i < n - 1; i++) ctx.quadraticCurveTo(p[2 * i], p[2 * i + 1], (p[2 * i] + p[2 * i + 2]) / 2, (p[2 * i + 1] + p[2 * i + 3]) / 2);
      ctx.lineTo(p[2 * n - 2], p[2 * n - 1]);
    }
    ctx.stroke();
  }

  function drawShape(ctx, it) {
    ctx.strokeStyle = it.color; ctx.fillStyle = it.color; ctx.lineWidth = it.w || 3; ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    const prims = it.kind === 'poly' ? [{ pts: it.pts, close: true }] : D.geom(it.kind, it);
    prims.forEach((g) => {
      ctx.setLineDash(g.dash ? [7, 6] : []);
      ctx.beginPath(); g.pts.forEach((p, i) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]))); if (g.close) ctx.closePath(); ctx.stroke();
      if (g.arrow) {
        ctx.setLineDash([]);
        const [a, b] = g.pts, ang = Math.atan2(b[1] - a[1], b[0] - a[0]), hh = 8 + (it.w || 3) * 2;
        ctx.beginPath(); ctx.moveTo(b[0] - hh * Math.cos(ang - 0.45), b[1] - hh * Math.sin(ang - 0.45)); ctx.lineTo(b[0], b[1]); ctx.lineTo(b[0] - hh * Math.cos(ang + 0.45), b[1] - hh * Math.sin(ang + 0.45)); ctx.stroke();
      }
    });
    ctx.setLineDash([]);
  }

  function drawText(ctx, it) {
    if (it._editing) return;
    D.measure(it);
    ctx.font = D.fontOf(it); ctx.fillStyle = it.color; ctx.textBaseline = 'top';
    if (it.sh) { ctx.shadowColor = 'rgba(0,0,0,.35)'; ctx.shadowBlur = 4; ctx.shadowOffsetX = 2; ctx.shadowOffsetY = 2; }
    it._lines.forEach((ln, i) => {
      let x = it.x; const y = it.y + i * it._lh, lw = ctx.measureText(ln).width;
      if (it.align === 'center') x += (it._w - lw) / 2; else if (it.align === 'right') x += it._w - lw;
      if (it.align === 'justify' && i < it._lines.length - 1 && ln.includes(' ')) {          // stretch spaces to fill the block
        const words = ln.split(' '), extra = (it._w - lw) / (words.length - 1);
        let cx = it.x; words.forEach((w) => { ctx.fillText(w, cx, y); cx += ctx.measureText(w + ' ').width + extra; });
      } else {
        ctx.fillText(ln, x, y);
        const fs = it.size * 2;
        if (it.u || it.s) {
          ctx.shadowColor = 'transparent'; ctx.lineWidth = Math.max(1, fs / 14); ctx.strokeStyle = it.color;
          if (it.u) { ctx.beginPath(); ctx.moveTo(x, y + fs * 1.08); ctx.lineTo(x + lw, y + fs * 1.08); ctx.stroke(); }
          if (it.s) { ctx.beginPath(); ctx.moveTo(x, y + fs * 0.55); ctx.lineTo(x + lw, y + fs * 0.55); ctx.stroke(); }
        }
      }
    });
    ctx.shadowColor = 'transparent'; ctx.shadowBlur = 0; ctx.shadowOffsetX = ctx.shadowOffsetY = 0;
  }

  function drawImg(ctx, it, redraw) {
    if (!it._img) { it._img = new Image(); it._img.onload = redraw; it._img.src = it.src; }
    if (it._img.complete) ctx.drawImage(it._img, it.x, it.y, it.w, it.h);
  }

  /* ======================= instruments ======================= */
  D.compassLegs = (it) => Math.max(it.r * 0.9 + 70, 150);
  D.compassHinge = function (it) {
    const L = D.compassLegs(it), half = it.r / 2, hgt = Math.sqrt(Math.max(0, L * L - half * half));
    const mx = it.x + (it.r / 2) * Math.cos(it.a), my = it.y + (it.r / 2) * Math.sin(it.a);
    return [mx + hgt * Math.sin(it.a), my - hgt * Math.cos(it.a)];
  };
  const NAVY = '#000455';
  function drawRuler(ctx, it) {
    const { len, h } = D.RULER;
    ctx.save(); ctx.translate(it.x, it.y); ctx.rotate(it.a);
    ctx.fillStyle = 'rgba(150,175,255,.22)'; ctx.strokeStyle = 'rgba(0,4,85,.7)'; ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.roundRect(0, 0, len, h, 6); ctx.fill(); ctx.stroke();
    ctx.fillStyle = NAVY; ctx.strokeStyle = NAVY; ctx.font = '600 11px Quicksand, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'top';
    for (let mm = 0; mm <= 120; mm++) {
      const x = (mm * CM) / 10, l = mm % 10 === 0 ? 15 : mm % 5 === 0 ? 10 : 6;
      ctx.lineWidth = mm % 10 === 0 ? 1.3 : 0.9; ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, l); ctx.stroke();
      if (mm % 10 === 0) ctx.fillText(String(mm / 10), x, 19);
    }
    ctx.fillStyle = 'rgba(0,4,85,.55)'; ctx.textAlign = 'right'; ctx.fillText('cm', len - 10, h - 17);
    ctx.fillStyle = '#fff'; ctx.strokeStyle = NAVY; ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.arc(len + 16, h / 2, 10, 0, TAU); ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.arc(len + 16, h / 2, 4, -2.4, 1.2); ctx.stroke();
    ctx.restore();
  }
  function drawProtractor(ctx, it) {
    const R = D.PROT.r;
    ctx.save(); ctx.translate(it.x, it.y); ctx.rotate(it.a);
    ctx.fillStyle = 'rgba(150,175,255,.22)'; ctx.strokeStyle = 'rgba(0,4,85,.7)'; ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.moveTo(-R, 14); ctx.lineTo(-R, 0); ctx.arc(0, 0, R, Math.PI, TAU); ctx.lineTo(R, 14); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(-R, 0); ctx.lineTo(R, 0); ctx.stroke();
    ctx.strokeStyle = NAVY; ctx.fillStyle = NAVY; ctx.font = '600 10px Quicksand, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    for (let d = 0; d <= 180; d++) {
      const a = (d * Math.PI) / 180, l = d % 10 === 0 ? 14 : d % 5 === 0 ? 9 : 5;
      ctx.lineWidth = d % 10 === 0 ? 1.2 : 0.8; ctx.beginPath();
      ctx.moveTo(R * Math.cos(a), -R * Math.sin(a)); ctx.lineTo((R - l) * Math.cos(a), -(R - l) * Math.sin(a)); ctx.stroke();
      if (d % 10 === 0 && d % 180 !== 0 || d === 0 || d === 180) { ctx.fillText(String(d), (R - 25) * Math.cos(a), -(R - 25) * Math.sin(a)); }
    }
    ctx.lineWidth = 1.2; ctx.beginPath(); ctx.moveTo(-8, 0); ctx.lineTo(8, 0); ctx.moveTo(0, -8); ctx.lineTo(0, 8); ctx.stroke();
    ctx.fillStyle = '#fff'; ctx.strokeStyle = NAVY; ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.arc(R + 16, 0, 10, 0, TAU); ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.arc(R + 16, 0, 4, -2.4, 1.2); ctx.stroke();
    ctx.restore();
  }
  function drawCompass(ctx, it) {
    const px = it.x + it.r * Math.cos(it.a), py = it.y + it.r * Math.sin(it.a), H = D.compassHinge(it);
    ctx.save();
    ctx.setLineDash([4, 6]); ctx.strokeStyle = 'rgba(0,4,85,.28)'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.arc(it.x, it.y, it.r, 0, TAU); ctx.stroke(); ctx.setLineDash([]);
    ctx.lineCap = 'round'; ctx.strokeStyle = NAVY; ctx.lineWidth = 5;
    ctx.beginPath(); ctx.moveTo(it.x, it.y); ctx.lineTo(H[0], H[1]); ctx.stroke();
    ctx.strokeStyle = '#2f3aa8'; ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(H[0], H[1]); ctx.stroke();
    ctx.fillStyle = '#fff'; ctx.strokeStyle = NAVY; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(H[0], H[1], 8, 0, TAU); ctx.fill(); ctx.stroke();
    ctx.fillStyle = NAVY; ctx.beginPath(); ctx.arc(it.x, it.y, 4, 0, TAU); ctx.fill();            // needle
    ctx.fillStyle = '#ff8a00'; ctx.beginPath(); ctx.arc(px, py, 5.5, 0, TAU); ctx.fill();         // pencil
    ctx.fillStyle = '#fff'; ctx.strokeStyle = NAVY; ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.arc(px, py, 10, 0, TAU); ctx.globalAlpha = 0.5; ctx.fill(); ctx.globalAlpha = 1; ctx.stroke();
    ctx.restore();
  }

  /** Instrument hit-test in world coordinates -> 'move' | 'rot' | null */
  D.instrHit = function (it, wx, wy, tol) {
    if (it.t === 'ruler') {
      const [lx, ly] = D.toLocal(it, wx, wy), { len, h } = D.RULER;
      if (Math.hypot(lx - (len + 16), ly - h / 2) < 12 + tol) return 'rot';
      return lx >= -tol && lx <= len + tol && ly >= -tol && ly <= h + tol ? 'move' : null;
    }
    if (it.t === 'protractor') {
      const [lx, ly] = D.toLocal(it, wx, wy), R = D.PROT.r;
      if (Math.hypot(lx - (R + 16), ly) < 12 + tol) return 'rot';
      if (Math.hypot(lx, ly) <= R + tol && ly <= tol) return 'move';
      return Math.abs(lx) <= R && ly >= 0 && ly <= 14 + tol ? 'move' : null;
    }
    if (it.t === 'compass') {
      const px = it.x + it.r * Math.cos(it.a), py = it.y + it.r * Math.sin(it.a), H = D.compassHinge(it);
      if (Math.hypot(wx - px, wy - py) < 14 + tol) return 'rot';
      if (Math.hypot(wx - it.x, wy - it.y) < 14 + tol) return 'move';
      const seg = (a, b) => { const dx = b[0] - a[0], dy = b[1] - a[1], t = PX.clamp(((wx - a[0]) * dx + (wy - a[1]) * dy) / (dx * dx + dy * dy || 1), 0, 1); return Math.hypot(a[0] + t * dx - wx, a[1] + t * dy - wy); };
      if (Math.hypot(wx - H[0], wy - H[1]) < 12 + tol || seg([it.x, it.y], H) < 8 + tol || seg([px, py], H) < 8 + tol) return 'move';
    }
    return null;
  };
  D.isInstrument = (it) => it.t === 'ruler' || it.t === 'protractor' || it.t === 'compass';

  /** Snappable edges of every instrument (world coordinates). */
  D.edges = function (items) {
    const out = [];
    items.forEach((it) => {
      if (it.t === 'ruler') {
        const { len, h } = D.RULER;
        [[0, 0, len, 0], [0, h, len, h]].forEach((e) => { const a = D.toWorld(it, e[0], e[1]), b = D.toWorld(it, e[2], e[3]); out.push({ type: 'seg', x1: a[0], y1: a[1], x2: b[0], y2: b[1] }); });
      } else if (it.t === 'protractor') {
        const R = D.PROT.r, a = D.toWorld(it, -R, 0), b = D.toWorld(it, R, 0);
        out.push({ type: 'seg', x1: a[0], y1: a[1], x2: b[0], y2: b[1] });
        out.push({ type: 'arc', cx: it.x, cy: it.y, r: R, it });
      } else if (it.t === 'compass') out.push({ type: 'arc', cx: it.x, cy: it.y, r: it.r });
    });
    return out;
  };
  /** Closest point on an edge: { x, y, d } */
  D.project = function (e, x, y) {
    if (e.type === 'seg') {
      const dx = e.x2 - e.x1, dy = e.y2 - e.y1, t = PX.clamp(((x - e.x1) * dx + (y - e.y1) * dy) / (dx * dx + dy * dy), 0, 1);
      const px = e.x1 + t * dx, py = e.y1 + t * dy;
      return { x: px, y: py, d: Math.hypot(px - x, py - y) };
    }
    const dx = x - e.cx, dy = y - e.cy, L = Math.hypot(dx, dy) || 1;
    if (e.it) {                                                      // protractor: only the upper rim is a ruler edge
      const [lx, ly] = D.toLocal(e.it, x, y);
      if (ly > 0) { const w = D.toWorld(e.it, lx >= 0 ? e.r : -e.r, 0); return { x: w[0], y: w[1], d: Math.hypot(w[0] - x, w[1] - y) }; }
    }
    return { x: e.cx + (dx / L) * e.r, y: e.cy + (dy / L) * e.r, d: Math.abs(L - e.r) };
  };

  /* ======================= item dispatcher ======================= */
  D.drawItem = function (ctx, it, redraw) {
    switch (it.t) {
      case 'pen': return drawStroke(ctx, it);
      case 'shape': return drawShape(ctx, it);
      case 'text': return drawText(ctx, it);
      case 'img': return drawImg(ctx, it, redraw);
      case 'ruler': return drawRuler(ctx, it);
      case 'protractor': return drawProtractor(ctx, it);
      case 'compass': return drawCompass(ctx, it);
    }
  };

  /* ======================= smart ink recognition ======================= */
  function rdp(pts, eps) {
    if (pts.length < 3) return pts;
    const a = pts[0], b = pts[pts.length - 1], dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy) || 1;
    let md = 0, mi = 0;
    for (let i = 1; i < pts.length - 1; i++) { const d = Math.abs(dy * pts[i][0] - dx * pts[i][1] + b[0] * a[1] - b[1] * a[0]) / L; if (d > md) { md = d; mi = i; } }
    if (md > eps) { const l = rdp(pts.slice(0, mi + 1), eps), r = rdp(pts.slice(mi), eps); return l.slice(0, -1).concat(r); }
    return [a, b];
  }
  /**
   * Recognise a rough stroke. Returns a shape item (without id/color) or null.
   * `k` is the zoom factor so thresholds stay constant on screen.
   */
  D.recognize = function (flat, k) {
    const pts = []; for (let i = 0; i < flat.length; i += 2) pts.push([flat[i], flat[i + 1]]);
    if (pts.length < 6) return null;
    let L = 0; for (let i = 1; i < pts.length; i++) L += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    pts.forEach((p) => { x0 = Math.min(x0, p[0]); y0 = Math.min(y0, p[1]); x1 = Math.max(x1, p[0]); y1 = Math.max(y1, p[1]); });
    const diag = Math.hypot(x1 - x0, y1 - y0);
    if (L < 40 / k) return null;
    const a = pts[0], b = pts[pts.length - 1], chord = Math.hypot(b[0] - a[0], b[1] - a[1]);

    /* ---- open stroke: straight line? ---- */
    if (chord > 0.25 * L) {
      const simp = rdp(pts, Math.max(4 / k, diag * 0.04));
      if (simp.length === 2 || chord / L > 0.94) {
        let ang = Math.atan2(b[1] - a[1], b[0] - a[0]);
        const step = Math.PI / 12, snapped = Math.round(ang / step) * step;
        if (Math.abs(ang - snapped) < 0.09) ang = snapped;                 // snap to 15° within ~5°
        return { t: 'shape', kind: 'line', x1: a[0], y1: a[1], x2: a[0] + chord * Math.cos(ang), y2: a[1] + chord * Math.sin(ang), label: 'Line' };
      }
      return null;
    }
    if (chord > 0.2 * L) return null;

    /* ---- closed stroke: circle / ellipse / polygon ---- */
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, rx = (x1 - x0) / 2, ry = (y1 - y0) / 2;
    if (rx < 6 / k || ry < 6 / k) return null;
    let sum = 0, sum2 = 0;
    pts.forEach((p) => { const r = Math.hypot((p[0] - cx) / rx, (p[1] - cy) / ry); sum += r; sum2 += r * r; });
    const mean = sum / pts.length, sd = Math.sqrt(Math.max(0, sum2 / pts.length - mean * mean)) / mean;
    const ring = pts.slice(); ring.push(ring[0]);
    const simp = rdp(ring, Math.max(5 / k, diag * 0.06));
    const verts = simp.slice(0, -1);
    const n = verts.length;
    if (sd < 0.09 && n >= 5) {
      const round = Math.abs(rx - ry) / Math.max(rx, ry) < 0.14;
      if (round) { const r = (rx + ry) / 2; return { t: 'shape', kind: 'circle', x1: cx - r, y1: cy - r, x2: cx + r, y2: cy + r, label: 'Circle' }; }
      return { t: 'shape', kind: 'ellipse', x1: x0, y1: y0, x2: x1, y2: y1, label: 'Ellipse' };
    }
    if (n === 4) {
      // rectangle when the corners sit close to the bounding box corners
      const corners = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
      const close = corners.every((c) => verts.some((v) => Math.hypot(v[0] - c[0], v[1] - c[1]) < 0.22 * diag));
      if (close) {
        const sq = Math.abs((x1 - x0) - (y1 - y0)) / Math.max(x1 - x0, y1 - y0) < 0.1;
        if (sq) { const s = ((x1 - x0) + (y1 - y0)) / 2; return { t: 'shape', kind: 'square', x1: x0, y1: y0, x2: x0 + s, y2: y0 + s, label: 'Square' }; }
        return { t: 'shape', kind: 'rect', x1: x0, y1: y0, x2: x1, y2: y1, label: 'Rectangle' };
      }
    }
    if (n >= 3 && n <= 6) return { t: 'shape', kind: 'poly', pts: verts.map((v) => [v[0], v[1]]), label: ['', '', '', 'Triangle', 'Quadrilateral', 'Pentagon', 'Hexagon'][n] };
    if (sd < 0.14) return { t: 'shape', kind: 'ellipse', x1: x0, y1: y0, x2: x1, y2: y1, label: 'Ellipse' };
    return null;
  };
})();
