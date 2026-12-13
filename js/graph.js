/* ==========================================================================
   PLOTTX · graph.js
   Graph Calculator workspace.
     • algebra rows (explicit, implicit, inequalities, parametric, polar, tables,
       regressions, derivatives, integrals) compiled by mathparse.js
     • automatic slider offers for undefined variables
     • points of interest: roots, y-intercepts, extrema, intersections
     • on-screen glass keypad, smart syntax help (auto-close brackets, inline errors)
     • geometry tools on the coordinate plane, linked live to the algebra list
   ========================================================================== */
(function () {
  'use strict';
  const PX = (window.PX = window.PX || {});
  const M = PX.Math;
  const { h, $, $$, clamp } = PX;
  const GR = (PX.graph = {});

  const COLORS = ['#c74440', '#2d70b3', '#388c46', '#6042a6', '#fa7e19', '#000000'];
  const TAU = Math.PI * 2;

  const G = {
    rows: [], vars: {}, view: { cx: 0, cy: 0, k: 110 },
    set: { grid: true, minor: true, nums: true, poi: true, deg: false },
    active: null, tab: 'algebra', hist: [], hi: -1, geo: null, pinned: [],
  };
  let root, cv, ctx, W = 0, H = 0, dpr = 1, geo, layer, rowsEl, keypad, tipEl, hintEl;
  const defs = { vars: new Set(), fns: new Set(), fnTable: {} };
  const S = {};                                   // evaluation scope (x, y, t, theta + slider values)
  let rowSeq = 0, poiCache = { key: '', list: [] };
  const redraw = PX.raf(() => draw());

  /* ======================= view maths ======================= */
  const V = G.view;
  const sx = (x) => W / 2 + (x - V.cx) * V.k;
  const sy = (y) => H / 2 - (y - V.cy) * V.k;
  const wx = (px) => V.cx + (px - W / 2) / V.k;
  const wy = (py) => V.cy - (py - H / 2) / V.k;

  /* ======================= rows ======================= */
  function newRow(text = '') { return { id: ++rowSeq, text, color: COLORS[(rowSeq - 1) % COLORS.length], hidden: false, a: null, kind: 'expr' }; }

  /** Rebuild the definitions table and analyse every row. */
  function analyzeAll() {
    defs.vars.clear(); defs.fns.clear(); defs.fnTable = {};
    const reFn = /^\s*([A-Za-z][A-Za-z0-9_]*)\s*\(\s*[A-Za-z_][\w\s,]*\)\s*=(?!=)/, reVar = /^\s*([A-Za-z][A-Za-z0-9_]*)\s*=(?![=<>])/;
    G.rows.forEach((r) => {
      if (r.kind !== 'expr') return;
      let m = reFn.exec(r.text);
      if (m && !(m[1] in M.FUNCS) && m[1].toLowerCase() !== 'y') { defs.fns.add(m[1]); return; }
      m = reVar.exec(r.text);
      if (m && !M.RESERVED.has(m[1]) && !(m[1] in M.CONSTS)) defs.vars.add(m[1]);
    });
    Object.keys(G.vars).forEach((n) => defs.vars.add(n));
    M.deg = G.set.deg;
    G.rows.forEach((r) => {
      r.a = null; r.res = ''; r.err = ''; r.unknown = [];
      if (r.kind === 'table') { r.a = { ok: true, kind: 'table' }; return; }
      const a = M.analyze(r.text, { vars: defs.vars, fns: defs.fns, fnTable: defs.fnTable });
      r.a = a;
      if (!a.ok) { r.err = a.error; return; }
      if (a.kind === 'fndef') defs.fnTable[a.name] = { params: a.params, body: a.body };
      r.unknown = (a.unknown || []).filter((n) => !(n in G.vars));
    });
    // slider variables from "a=2" rows
    G.rows.forEach((r) => {
      const a = r.a;
      if (!a || !a.ok || a.kind !== 'vardef') return;
      let val = NaN; try { val = a.f({ ...scopeVars() }); } catch (e) { /* ignore */ }
      if (!isFinite(val)) { r.err = 'Value is undefined'; return; }
      const v = G.vars[a.name];
      if (!v || v.owner !== r.id) {
        const span = Math.max(10, Math.abs(val) * 2);
        G.vars[a.name] = { value: val, min: -span, max: span, step: span > 20 ? 1 : 0.1, owner: r.id };
      } else if (!v.keep) v.value = val;
      v.keep = false;
    });
    // drop sliders whose owner vanished
    Object.keys(G.vars).forEach((n) => { const v = G.vars[n]; if (!G.rows.some((r) => r.id === v.owner)) delete G.vars[n]; });
    // second pass: rows may reference variables created above
    Object.keys(G.vars).forEach((n) => defs.vars.add(n));
    syncScope();
    G.rows.forEach((r) => {
      if (r.kind !== 'expr' || !r.a || !r.a.ok) return;
      r.unknown = (r.a.unknown || []).filter((n) => !(n in G.vars));
      if (r.a.kind === 'value') { try { const v = r.a.f(S); r.res = '= ' + M.fmt(v); const ex = M.exact(v); if (ex) r.res += '  ≈  ' + ex; } catch (e) { /* none */ } }
      if (r.a.kind === 'point') { try { r.res = `(${M.fmt(r.a.fx(S))}, ${M.fmt(r.a.fy(S))})`; } catch (e) { /* none */ } }
      if (r.a.kind === 'regress') fitRegression(r);
    });
  }
  function scopeVars() { const o = {}; Object.keys(G.vars).forEach((n) => { o[n] = G.vars[n].value; }); return o; }
  function syncScope() {
    Object.keys(S).forEach((k) => { if (!['x', 'y', 't', 'theta', 'r'].includes(k)) delete S[k]; });
    Object.assign(S, scopeVars());
    // table columns are exposed as x_n / y_n lists for regressions (handled in fitRegression)
  }

  /* ---------- evaluation helpers ---------- */
  function evalY(r, x) {                                     // y = f(x) rows and f(x) definitions
    const a = r.a;
    S.x = x;
    if (a.restr && !a.restr.test(S)) return NaN;
    if (a.kind === 'fndef') { const p = a.params[0]; const sv = S[p]; S[p] = x; const v = a.body(S); S[p] = sv; return v; }
    return a.f(S);
  }
  const isFunc = (r) => r.a && r.a.ok && (r.a.kind === 'func' || (r.a.kind === 'fndef' && r.a.params.length === 1));

  /* ======================= regression (Levenberg–Marquardt) ======================= */
  function tableData(n) { const t = G.rows.find((r) => r.kind === 'table' && r.n === n); if (!t) return null; const pts = []; t.xs.forEach((x, i) => { const X = parseFloat(x), Y = parseFloat(t.ys[i]); if (isFinite(X) && isFinite(Y)) pts.push([X, Y]); }); return pts; }
  function fitRegression(r) {
    r.res = ''; r.fit = null;
    const a = r.a, lhs = a.lhs;
    const mY = lhs.t === 'var' && /^y_(\d+)$/.exec(lhs.n);
    if (!mY) { r.err = 'Left side must be a table column like y_1'; return; }
    const n = +mY[1], data = tableData(n);
    if (!data || data.length < 2) { r.err = `Table ${n} needs at least two numeric rows`; return; }
    const names = [...a.rhs ? freeNames(a.rhs) : []];
    const xName = 'x_' + n, params = names.filter((v) => v !== xName && !(v in G.vars) && !M.RESERVED.has(v));
    const f = compileLocal(a.rhs);
    const sc = { ...S }; let p = params.map(() => 1);
    const model = (xv, pv) => { sc[xName] = xv; params.forEach((nm, i) => { sc[nm] = pv[i]; }); return f(sc); };
    const sse = (pv) => data.reduce((s, d) => s + Math.pow(d[1] - model(d[0], pv), 2), 0);
    let lambda = 1e-2, cost = sse(p);
    for (let it = 0; it < 80 && params.length; it++) {
      const J = data.map((d) => params.map((_, j) => { const e = 1e-6 * Math.max(1, Math.abs(p[j])), q = p.slice(); q[j] += e; return (model(d[0], q) - model(d[0], p)) / e; }));
      const res = data.map((d) => d[1] - model(d[0], p));
      const n2 = params.length, A = Array.from({ length: n2 }, () => new Array(n2).fill(0)), g = new Array(n2).fill(0);
      data.forEach((_, i) => { for (let a1 = 0; a1 < n2; a1++) { g[a1] += J[i][a1] * res[i]; for (let b1 = 0; b1 < n2; b1++) A[a1][b1] += J[i][a1] * J[i][b1]; } });
      for (let i = 0; i < n2; i++) A[i][i] *= 1 + lambda;
      const dp = solve(A, g); if (!dp) break;
      const q = p.map((v, i) => v + dp[i]), c2 = sse(q);
      if (isFinite(c2) && c2 < cost) { p = q; const done = Math.abs(cost - c2) < 1e-14 * (1 + cost); cost = c2; lambda *= 0.4; if (done) break; } else lambda *= 4;
      if (lambda > 1e12) break;
    }
    const mean = data.reduce((s, d) => s + d[1], 0) / data.length, sst = data.reduce((s, d) => s + Math.pow(d[1] - mean, 2), 0);
    const r2 = sst ? 1 - cost / sst : 1;
    r.fit = { params: Object.fromEntries(params.map((nm, i) => [nm, p[i]])), r2, xName, f: (x) => model(x, p) };
    r.res = params.map((nm, i) => `${nm} = ${M.fmt(p[i], 5)}`).join(',  ') + (params.length ? ',  ' : '') + `R² = ${M.fmt(r2, 4)}`;
  }
  function freeNames(ast) { const out = new Set(); (function w(n) { if (!n) return; if (n.t === 'var' && !(n.n in M.CONSTS)) out.add(n.n); ['l', 'r', 'e'].forEach((k) => n[k] && w(n[k])); (n.args || []).forEach(w); (n.items || []).forEach(w); })(ast); return out; }
  function compileLocal(ast) {                               // compile a stand-alone AST through the public analyser path
    const text = JSON.stringify(ast);
    const cached = compileLocal.c || (compileLocal.c = new Map());
    if (cached.has(text)) return cached.get(text);
    const f = M.compileAst(ast, { vars: defs.vars, fns: defs.fns, fnTable: defs.fnTable });
    cached.set(text, f); return f;
  }
  function solve(A, b) {                                     // Gaussian elimination
    const n = b.length, m = A.map((r, i) => [...r, b[i]]);
    for (let i = 0; i < n; i++) {
      let p = i; for (let r = i + 1; r < n; r++) if (Math.abs(m[r][i]) > Math.abs(m[p][i])) p = r;
      if (Math.abs(m[p][i]) < 1e-18) return null;
      [m[i], m[p]] = [m[p], m[i]];
      for (let r = i + 1; r < n; r++) { const f = m[r][i] / m[i][i]; for (let c = i; c <= n; c++) m[r][c] -= f * m[i][c]; }
    }
    const x = new Array(n);
    for (let i = n - 1; i >= 0; i--) { let s = m[i][n]; for (let c = i + 1; c < n; c++) s -= m[i][c] * x[c]; x[i] = s / m[i][i]; }
    return x;
  }

  /* ======================= points of interest ======================= */
  function computePOI() {
    const key = [V.cx.toFixed(4), V.cy.toFixed(4), V.k.toFixed(3), W, G.rows.map((r) => r.text + r.hidden).join('|'), JSON.stringify(scopeVars()), G.set.deg].join('~');
    if (poiCache.key === key) return poiCache.list;
    const out = [], fr = G.rows.filter((r) => isFunc(r) && !r.hidden && !r.unknown.length);
    const x0 = wx(0), x1 = wx(W), N = 500, dx = (x1 - x0) / N;
    const safe = (r, x) => { try { return evalY(r, x); } catch (e) { return NaN; } };
    const add = (r, kind, x, y) => { if (isFinite(x) && isFinite(y) && !out.some((p) => Math.abs(p.x - x) < 1e-6 && Math.abs(p.y - y) < 1e-6)) out.push({ kind, x, y, color: r.color }); };
    const bis = (f, a, b) => { let fa = f(a); for (let i = 0; i < 60; i++) { const m = (a + b) / 2, fm = f(m); if ((fa < 0) === (fm < 0)) { a = m; fa = fm; } else b = m; } return (a + b) / 2; };
    fr.forEach((r) => {
      const ys = []; for (let i = 0; i <= N; i++) ys.push(safe(r, x0 + i * dx));
      for (let i = 0; i < N; i++) {
        const a = ys[i], b = ys[i + 1];
        if (isFinite(a) && isFinite(b) && a * b < 0 && Math.abs(a - b) < (H / V.k) * 2) { const x = bis((t) => safe(r, t), x0 + i * dx, x0 + (i + 1) * dx); const y = safe(r, x); if (Math.abs(y) < 1e-4 * Math.max(1, Math.abs(a), Math.abs(b))) add(r, 'Root', x, 0); }
        else if (a === 0 && isFinite(a)) add(r, 'Root', x0 + i * dx, 0);
        if (i > 0 && isFinite(ys[i - 1]) && isFinite(a) && isFinite(b)) {
          const d1 = a - ys[i - 1], d2 = b - a;
          if ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) {                     // extremum: golden-section refinement
            let lo = x0 + (i - 1) * dx, hi = x0 + (i + 1) * dx; const sgn = d1 > 0 ? -1 : 1, gr = 0.618034;
            for (let k = 0; k < 60; k++) { const c = hi - gr * (hi - lo), d = lo + gr * (hi - lo); if (sgn * safe(r, c) < sgn * safe(r, d)) hi = d; else lo = c; }
            const x = (lo + hi) / 2, y = safe(r, x);
            if (isFinite(y) && Math.abs(y) < 1e9) add(r, d1 > 0 ? 'Local max' : 'Local min', x, y);
          }
        }
      }
      const y0 = safe(r, 0); if (isFinite(y0) && x0 < 0 && x1 > 0) add(r, 'Y-intercept', 0, y0);
    });
    for (let i = 0; i < fr.length; i++) for (let j = i + 1; j < fr.length; j++) {
      const f = (x) => safe(fr[i], x) - safe(fr[j], x);
      let prev = f(x0);
      for (let k = 1; k <= N; k++) {
        const x = x0 + k * dx, cur = f(x);
        if (isFinite(prev) && isFinite(cur) && prev * cur < 0 && Math.abs(prev - cur) < (H / V.k) * 2) { const xr = bis(f, x - dx, x); add(fr[i], 'Intersection', xr, safe(fr[i], xr)); }
        prev = cur;
      }
    }
    poiCache = { key, list: out };
    return out;
  }
  const poiText = (p) => {
    const ex = (v) => { const e = M.exact(v); return e ? `${e} ≈ ${M.fmt(v, 5)}` : M.fmt(v, 6); };
    return `${p.kind}\n(${ex(p.x)}, ${ex(p.y)})`;
  };

  /* ======================= drawing ======================= */
  function niceStep() {
    const raw = 90 / V.k, mag = Math.pow(10, Math.floor(Math.log10(raw)));
    for (const m of [1, 2, 5, 10]) if (m * mag * V.k >= 70) return { step: m * mag, sub: m === 2 ? 4 : 5 };
    return { step: 10 * mag, sub: 5 };
  }
  const tick = (v, step) => { const d = Math.max(0, -Math.floor(Math.log10(step)) + (step < 1 ? 0 : 0)); const s = (+v.toFixed(Math.min(10, d + 1))).toString(); return s === '-0' ? '0' : s; };

  function drawGrid(g) {
    const { step, sub } = niceStep(), ms = step / sub;
    const xmin = wx(0), xmax = wx(W), ymin = wy(H), ymax = wy(0);
    g.save();
    if (G.set.grid) {
      if (G.set.minor) {
        g.strokeStyle = 'rgba(0,0,0,.38)'; g.lineWidth = 0.6; g.beginPath();
        for (let x = Math.ceil(xmin / ms) * ms; x <= xmax; x += ms) { const p = Math.round(sx(x)) + 0.5; g.moveTo(p, 0); g.lineTo(p, H); }
        for (let y = Math.ceil(ymin / ms) * ms; y <= ymax; y += ms) { const p = Math.round(sy(y)) + 0.5; g.moveTo(0, p); g.lineTo(W, p); }
        g.stroke();
      }
      g.strokeStyle = 'rgba(0,0,0,.8)'; g.lineWidth = 1; g.beginPath();
      for (let x = Math.ceil(xmin / step) * step; x <= xmax; x += step) { const p = Math.round(sx(x)) + 0.5; g.moveTo(p, 0); g.lineTo(p, H); }
      for (let y = Math.ceil(ymin / step) * step; y <= ymax; y += step) { const p = Math.round(sy(y)) + 0.5; g.moveTo(0, p); g.lineTo(W, p); }
      g.stroke();
    }
    // axes
    g.strokeStyle = '#000'; g.lineWidth = 3; g.beginPath();
    const ax = sx(0), ay = sy(0);
    if (ax >= -2 && ax <= W + 2) { g.moveTo(ax, 0); g.lineTo(ax, H); }
    if (ay >= -2 && ay <= H + 2) { g.moveTo(0, ay); g.lineTo(W, ay); }
    g.stroke();
    if (G.set.nums) {
      g.fillStyle = '#000'; g.font = '600 14px Quicksand, sans-serif'; // axis digits: plain Quicksand (was Orbitron)
      const axisY = clamp(ay, 6, H - 22), axisX = clamp(ax, 40, W - 8);
      g.textBaseline = 'top'; g.textAlign = 'right';
      for (let x = Math.ceil(xmin / step) * step; x <= xmax; x += step) { const px = sx(x); if (px < 24 || px > W - 4) continue; g.fillText(tick(x, step), px - 4, axisY + 4); }
      for (let y = Math.ceil(ymin / step) * step; y <= ymax; y += step) { if (Math.abs(y) < step / 1000) continue; const py = sy(y); if (py < 8 || py > H - 24) continue; g.fillText(tick(y, step), axisX - 5, py + 3); }
    }
    g.restore();
  }

  function drawRow(g, r) {
    const a = r.a; if (!a || !a.ok || r.hidden) return;
    if (r.unknown && r.unknown.length) return;
    g.save(); g.strokeStyle = r.color; g.fillStyle = r.color; g.lineWidth = 2.6; g.lineJoin = 'round'; g.lineCap = 'round';
    try {
      switch (a.kind) {
        case 'func': case 'fndef': if (isFunc(r)) plotFunc(g, r); break;
        case 'vline': { S.x = 0; const c = a.f(S); if (isFinite(c)) { const p = sx(c); g.beginPath(); g.moveTo(p, 0); g.lineTo(p, H); g.stroke(); } break; }
        case 'implicit': contour(g, a.f, a.restr, false); break;
        case 'ineq': shade(g, a, r); break;
        case 'param': plotParam(g, a); break;
        case 'polar': plotPolar(g, a); break;
        case 'point': { const X = a.fx(S), Y = a.fy(S); if (isFinite(X) && isFinite(Y)) dot(g, sx(X), sy(Y), r.color, `(${M.fmt(X, 4)}, ${M.fmt(Y, 4)})`); break; }
        case 'table': { r.xs.forEach((x, i) => { const X = parseFloat(x), Y = parseFloat(r.ys[i]); if (isFinite(X) && isFinite(Y)) dot(g, sx(X), sy(Y), r.color); }); break; }
        case 'regress': if (r.fit) { g.beginPath(); let pen = false; for (let px = 0; px <= W; px += 2) { const y = r.fit.f(wx(px)); if (!isFinite(y)) { pen = false; continue; } pen ? g.lineTo(px, sy(y)) : g.moveTo(px, sy(y)); pen = true; } g.stroke(); } break;
      }
    } catch (e) { /* skip row on numeric failure */ }
    g.restore();
  }
  function dot(g, x, y, color, label) {
    g.fillStyle = color; g.strokeStyle = '#fff'; g.lineWidth = 2; g.beginPath(); g.arc(x, y, 5.5, 0, TAU); g.fill(); g.stroke();
    if (label) { g.fillStyle = '#000455'; g.font = '600 12px Quicksand, sans-serif'; g.textAlign = 'left'; g.textBaseline = 'bottom'; g.fillText(label, x + 8, y - 6); }
  }
  function plotFunc(g, r) {
    g.beginPath(); let pen = false, py = 0;
    const lim = H * 1.5;
    for (let px = 0; px <= W; px++) {
      const y = evalY(r, wx(px)), s = sy(y);
      if (!isFinite(s) || Math.abs(s) > 1e6) { pen = false; continue; }
      if (pen && Math.abs(s - py) > lim) pen = false;                      // asymptote: lift the pen
      pen ? g.lineTo(px, s) : g.moveTo(px, s);
      pen = true; py = s;
    }
    g.stroke();
  }
  function plotParam(g, a) {
    const lo = a.restr && a.restr.range.lo != null ? a.restr.range.lo : 0, hi = a.restr && a.restr.range.hi != null ? a.restr.range.hi : TAU;
    g.beginPath(); let pen = false;
    for (let i = 0; i <= 1200; i++) {
      S.t = lo + ((hi - lo) * i) / 1200;
      const X = a.fx(S), Y = a.fy(S);
      if (!isFinite(X) || !isFinite(Y)) { pen = false; continue; }
      pen ? g.lineTo(sx(X), sy(Y)) : g.moveTo(sx(X), sy(Y)); pen = true;
    }
    g.stroke();
  }
  function plotPolar(g, a) {
    const lo = a.restr && a.restr.range.lo != null ? a.restr.range.lo : 0, hi = a.restr && a.restr.range.hi != null ? a.restr.range.hi : TAU;
    g.beginPath(); let pen = false;
    for (let i = 0; i <= 1800; i++) {
      const th = lo + ((hi - lo) * i) / 1800; S.theta = G.set.deg ? (th * 180) / Math.PI : th;
      const rr = a.f(S);
      if (!isFinite(rr)) { pen = false; continue; }
      const X = rr * Math.cos(th), Y = rr * Math.sin(th);
      pen ? g.lineTo(sx(X), sy(Y)) : g.moveTo(sx(X), sy(Y)); pen = true;
    }
    g.stroke();
  }
  /** Marching squares on F(x,y)=0. */
  function contour(g, f, restr, dashed, cell = 5) {
    const nx = Math.ceil(W / cell) + 1, ny = Math.ceil(H / cell) + 1, v = new Float64Array(nx * ny);
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { S.x = wx(i * cell); S.y = wy(j * cell); let z = f(S); if (restr && !restr.test(S)) z = NaN; v[j * nx + i] = z; }
    if (dashed) g.setLineDash([8, 6]);
    g.beginPath();
    const lerp = (a, b, pa, pb) => (a === b ? 0.5 : (0 - a) / (b - a)) * (pb - pa) + pa;
    for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
      const a = v[j * nx + i], b = v[j * nx + i + 1], c = v[(j + 1) * nx + i + 1], d = v[(j + 1) * nx + i];
      if (!(isFinite(a) && isFinite(b) && isFinite(c) && isFinite(d))) continue;
      const code = (a > 0 ? 8 : 0) | (b > 0 ? 4 : 0) | (c > 0 ? 2 : 0) | (d > 0 ? 1 : 0);
      if (code === 0 || code === 15) continue;
      const x0 = i * cell, y0 = j * cell, x1 = x0 + cell, y1 = y0 + cell;
      const T = [lerp(a, b, x0, x1), y0], R = [x1, lerp(b, c, y0, y1)], B = [lerp(d, c, x0, x1), y1], L = [x0, lerp(a, d, y0, y1)];
      const seg = (p, q) => { g.moveTo(p[0], p[1]); g.lineTo(q[0], q[1]); };
      switch (code) {
        case 1: case 14: seg(L, B); break; case 2: case 13: seg(B, R); break; case 3: case 12: seg(L, R); break;
        case 4: case 11: seg(T, R); break; case 6: case 9: seg(T, B); break; case 7: case 8: seg(L, T); break;
        case 5: seg(L, T); seg(B, R); break; case 10: seg(T, R); seg(L, B); break;
      }
    }
    g.stroke(); g.setLineDash([]);
  }
  function shade(g, a, r) {
    const cell = 4;
    g.save(); g.globalAlpha = 0.2; g.fillStyle = r.color;
    for (let py = 0; py < H; py += cell) {
      let run = -1;
      for (let px = 0; px <= W; px += cell) {
        let ok = false;
        if (px < W) { S.x = wx(px + cell / 2); S.y = wy(py + cell / 2); const z = a.f(S); ok = isFinite(z) && (a.less ? z < 0 : z > 0) && (!a.restr || a.restr.test(S)); }
        if (ok && run < 0) run = px; else if (!ok && run >= 0) { g.fillRect(run, py, px - run, cell); run = -1; }
      }
    }
    g.restore();
    g.lineWidth = 2; contour(g, a.f, a.restr, a.strict, 6);
  }

  function draw() {
    if (!W) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, W, H);
    drawGrid(ctx);
    G.rows.forEach((r) => drawRow(ctx, r));
    geo.draw(ctx);
    if (G.set.poi) {
      computePOI().forEach((p) => {
        const x = sx(p.x), y = sy(p.y); if (x < -10 || x > W + 10 || y < -10 || y > H + 10) return;
        ctx.fillStyle = 'rgba(70,76,120,.85)'; ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(x, y, 4.2, 0, TAU); ctx.fill(); ctx.stroke();
      });
    }
    G.pinned.forEach((p) => pill(ctx, sx(p.x), sy(p.y), poiText(p)));
  }
  function pill(g, x, y, text) {
    const lines = text.split('\n'); g.save(); g.font = '600 12px Quicksand, sans-serif';
    const w = Math.max(...lines.map((l) => g.measureText(l).width)) + 16, hh = lines.length * 16 + 10;
    const px = clamp(x + 10, 4, W - w - 4), py = clamp(y - hh - 8, 4, H - hh - 4);
    g.fillStyle = 'rgba(0,4,85,.92)'; g.beginPath(); g.roundRect(px, py, w, hh, 8); g.fill();
    g.fillStyle = '#fff'; g.textAlign = 'left'; g.textBaseline = 'top'; lines.forEach((l, i) => g.fillText(l, px + 8, py + 6 + i * 16)); g.restore();
  }

  /* ======================= canvas interaction ======================= */
  const pointers = new Map(); let pan = null, pinch = null, geoActive = false;
  const pos = (e) => { const r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  function bindCanvas() {
    cv.addEventListener('pointerdown', (e) => {
      cv.setPointerCapture(e.pointerId); const [x, y] = pos(e); pointers.set(e.pointerId, [x, y]);
      PX.app.focus = 'graph'; tipEl.classList.remove('show');
      if (pointers.size === 2) { const p = [...pointers.values()]; pinch = { d: Math.hypot(p[0][0] - p[1][0], p[0][1] - p[1][1]), k: V.k, c: [(p[0][0] + p[1][0]) / 2, (p[0][1] + p[1][1]) / 2] }; pinch.w = [wx(pinch.c[0]), wy(pinch.c[1])]; pan = null; geoActive = false; return; }
      if (G.tab === 'tools') { geoActive = geo.down(x, y, e); if (geoActive) { redraw(); return; } }
      else {
        const poi = nearPOI(x, y);
        if (poi) { const i = G.pinned.findIndex((p) => p.x === poi.x && p.y === poi.y); i >= 0 ? G.pinned.splice(i, 1) : G.pinned.push(poi); redraw(); return; }
      }
      pan = { last: [x, y] };
    });
    cv.addEventListener('pointermove', (e) => {
      const [x, y] = pos(e);
      if (pointers.has(e.pointerId)) pointers.set(e.pointerId, [x, y]);
      if (pinch && pointers.size === 2) {
        const p = [...pointers.values()], d = Math.hypot(p[0][0] - p[1][0], p[0][1] - p[1][1]), c = [(p[0][0] + p[1][0]) / 2, (p[0][1] + p[1][1]) / 2];
        V.k = clamp(pinch.k * (d / pinch.d), 0.5, 1e6); V.cx = pinch.w[0] - (c[0] - W / 2) / V.k; V.cy = pinch.w[1] + (c[1] - H / 2) / V.k; redraw(); return;
      }
      if (geoActive) { geo.move(x, y); redraw(); return; }
      if (pan) { V.cx -= (x - pan.last[0]) / V.k; V.cy += (y - pan.last[1]) / V.k; pan.last = [x, y]; redraw(); return; }
      if (G.tab === 'tools') { geo.move(x, y); return; }
      const poi = G.set.poi && nearPOI(x, y);
      if (poi) { tipEl.textContent = poiText(poi); tipEl.style.left = clamp(x + 14, 4, W - 150) + 'px'; tipEl.style.top = clamp(y - 56, 4, H - 60) + 'px'; tipEl.classList.add('show'); cv.style.cursor = 'pointer'; }
      else { tipEl.classList.remove('show'); cv.style.cursor = ''; }
    });
    const up = (e) => { pointers.delete(e.pointerId); if (pointers.size < 2) pinch = null; if (geoActive) { geo.up(); geoActive = false; } if (!pointers.size) { pan = null; } };
    cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
    cv.addEventListener('dblclick', (e) => { if (G.tab === 'tools') { const [x, y] = pos(e); geo.dbl(x, y); } });
    cv.addEventListener('wheel', (e) => { e.preventDefault(); const [x, y] = pos(e); zoomAt(x, y, Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0016))); }, { passive: false });
  }
  function nearPOI(x, y) {
    if (!G.set.poi) return null;
    let best = null, bd = 12;
    computePOI().forEach((p) => { const d = Math.hypot(sx(p.x) - x, sy(p.y) - y); if (d < bd) { bd = d; best = p; } });
    return best;
  }
  function zoomAt(x, y, f) {
    const X = wx(x), Y = wy(y); V.k = clamp(V.k * f, 0.5, 1e6);
    V.cx = X - (x - W / 2) / V.k; V.cy = Y + (y - H / 2) / V.k; redraw();
  }

  /* ======================= algebra panel ======================= */
  function addRow(text = '', after, focus = true) {
    const r = newRow(text), i = after != null ? G.rows.findIndex((q) => q.id === after) + 1 : G.rows.length;
    G.rows.splice(i, 0, r); renderRows(); if (focus) focusRow(r.id); return r;
  }
  function focusRow(id) { const el = $(`.g-row[data-id="${id}"] .g-in`, rowsEl); if (el) el.focus(); }
  function renderRows() {
    rowsEl.innerHTML = '';
    G.rows.forEach((r, i) => rowsEl.append(rowEl(r, i)));
    G.rows.forEach(updateRowUI);
    renderGeoRows();
  }
  function rowEl(r, idx) {
    const el = h('div', { class: 'g-row' + (G.active === r.id ? ' active' : ''), 'data-id': r.id });
    const num = h('button', { class: 'g-num', type: 'button', title: 'Show / hide', onclick: () => { r.hidden = !r.hidden; updateRowUI(r); redraw(); } }, h('span', { class: 'n' }, String(idx + 1)), h('i', { class: 'dot' }));
    const main = h('div', { class: 'g-main' });
    if (r.kind === 'table') main.append(tableEl(r));
    else {
      const inp = h('input', { class: 'g-in', type: 'text', placeholder: 'Input…', value: r.text, spellcheck: 'false', autocomplete: 'off', autocapitalize: 'off', 'aria-label': 'Expression ' + (idx + 1) });
      if (matchMedia('(pointer:coarse)').matches) inp.setAttribute('inputmode', 'none');
      inp.addEventListener('focus', () => { G.active = r.id; $$('.g-row', rowsEl).forEach((x) => x.classList.toggle('active', +x.dataset.id === r.id)); showKeypad(true); PX.app.focus = 'graph'; });
      inp.addEventListener('input', () => { r.text = inp.value; changed(false); });
      inp.addEventListener('change', () => commit());
      inp.addEventListener('keydown', (e) => rowKey(e, r, inp));
      main.append(inp);
    }
    main.append(h('div', { class: 'g-res' }), h('div', { class: 'g-chips' }), h('div', { class: 'g-sliders' }));
    el.append(num, main);
    return el;
  }
  /** Smart typing: auto-close brackets, skip closers, remove empty pairs, Enter adds a row. */
  function rowKey(e, r, inp) {
    const pairs = { '(': ')', '[': ']', '{': '}' }, s = inp.selectionStart, t = inp.selectionEnd, v = inp.value;
    if (pairs[e.key] && !e.ctrlKey && !e.metaKey) {
      e.preventDefault(); inp.setRangeText(e.key + v.slice(s, t) + pairs[e.key], s, t, 'end'); inp.setSelectionRange(s + 1 + (t - s), s + 1 + (t - s)); if (t === s) inp.setSelectionRange(s + 1, s + 1);
      inp.dispatchEvent(new Event('input')); return;
    }
    if ([')', ']', '}'].includes(e.key) && v[s] === e.key && s === t) { e.preventDefault(); inp.setSelectionRange(s + 1, s + 1); return; }
    if (e.key === 'Backspace' && s === t && s > 0 && pairs[v[s - 1]] === v[s]) { e.preventDefault(); inp.setRangeText('', s - 1, s + 1, 'end'); inp.dispatchEvent(new Event('input')); return; }
    if (e.key === 'Backspace' && !v) {
      const i = G.rows.findIndex((q) => q.id === r.id);
      if (G.rows.length > 1) { e.preventDefault(); G.rows.splice(i, 1); renderRows(); changed(true); const prev = G.rows[Math.max(0, i - 1)]; focusRow(prev.id); }
      return;
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      if (r.text.trim().toLowerCase() === 'table') { r.kind = 'table'; r.text = ''; Object.assign(r, newTable()); renderRows(); changed(true); return; }
      const i = G.rows.findIndex((q) => q.id === r.id);
      const nxt = G.rows[i + 1];
      if (nxt && !nxt.text && nxt.kind === 'expr') focusRow(nxt.id); else addRow('', r.id);
      commit(); return;
    }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      const i = G.rows.findIndex((q) => q.id === r.id) + (e.key === 'ArrowDown' ? 1 : -1);
      if (G.rows[i]) { e.preventDefault(); focusRow(G.rows[i].id); }
    }
  }
  function newTable() {
    const n = G.rows.filter((q) => q.kind === 'table').length + 1;
    return { n, xs: ['1', '2', '3', ''], ys: ['2', '4', '5', ''] };
  }
  function tableEl(r) {
    const wrap = h('div', { class: 'g-table' });
    const draw = () => {
      wrap.innerHTML = '';
      const t = h('table', null, h('tr', null, h('th', { html: `x<sub>${r.n}</sub>` }), h('th', { html: `y<sub>${r.n}</sub>` })));
      r.xs.forEach((_, i) => {
        const mk = (arr) => { const c = h('input', { type: 'text', inputmode: 'decimal', value: arr[i], 'aria-label': 'table cell' }); c.oninput = () => { arr[i] = c.value; if (i === r.xs.length - 1 && c.value) { r.xs.push(''); r.ys.push(''); draw(); const nx = $$('input', wrap); nx[i * 2 + (arr === r.xs ? 0 : 1)].focus(); } changed(false); }; c.onchange = commit; c.onfocus = () => { G.active = r.id; showKeypad(false); }; return h('td', null, c); };
        t.append(h('tr', null, mk(r.xs), mk(r.ys)));
      });
      wrap.append(t);
    };
    draw();
    return wrap;
  }
  /** result line, error line, slider offers and sliders for one row */
  function updateRowUI(r) {
    const el = $(`.g-row[data-id="${r.id}"]`, rowsEl); if (!el) return;
    el.classList.toggle('hidden', r.hidden);
    el.style.setProperty('--c', r.color);
    const res = $('.g-res', el), chips = $('.g-chips', el), sl = $('.g-sliders', el);
    el.classList.toggle('err', !!r.err);
    el.classList.toggle('plotted', !!(r.a && r.a.ok && !['empty', 'value', 'vardef'].includes(r.a.kind)) || r.kind === 'table');
    res.className = 'g-res' + (r.err ? ' bad' : '');
    res.textContent = r.err ? hintFor(r) : r.res || '';
    // slider offers for undefined variables
    chips.innerHTML = '';
    (r.unknown || []).forEach((n) => chips.append(h('button', { class: 'g-chip', type: 'button', onclick: () => { addSlider(n, r); } }, h('span', { html: PX.icon('sparkle', 12) }), `Add slider: ${n}`)));
    // sliders owned by this row
    const owned = Object.keys(G.vars).filter((n) => G.vars[n].owner === r.id);
    const have = new Set($$('.g-sl', sl).map((x) => x.dataset.name));
    if (owned.length !== have.size || owned.some((n) => !have.has(n))) { sl.innerHTML = ''; owned.forEach((n) => sl.append(sliderEl(n, r))); }
    else owned.forEach((n) => { const s = $(`.g-sl[data-name="${n}"]`, sl), v = G.vars[n]; if (s && document.activeElement !== $('.g-val', s)) { $('.g-val', s).value = +(+v.value).toFixed(4); $('.rng', s).value = v.value; } });
  }
  function hintFor(r) {
    let e = r.err;
    if (/Unexpected end/.test(e)) e += ' – check for a missing ")" or operand';
    return e;
  }
  function sliderEl(name, r) {
    const v = G.vars[name];
    const rng = h('input', { type: 'range', class: 'rng', min: v.min, max: v.max, step: v.step, value: v.value, 'aria-label': 'Slider ' + name });
    const val = h('input', { type: 'text', class: 'g-val', value: +(+v.value).toFixed(4), 'aria-label': name + ' value' });
    const lo = h('input', { type: 'text', class: 'g-bound', value: v.min, 'aria-label': 'min' }), hi = h('input', { type: 'text', class: 'g-bound', value: v.max, 'aria-label': 'max' });
    const fill = () => rng.style.setProperty('--p', ((rng.value - v.min) / (v.max - v.min)) * 100 + '%');
    const set = (x) => {
      v.value = x; v.keep = true; val.value = +(+x).toFixed(4); rng.value = x; fill();
      const own = G.rows.find((q) => q.id === v.owner);
      if (own && own.a && own.a.kind === 'vardef') { own.text = `${name}=${+(+x).toFixed(4)}`; const inp = $(`.g-row[data-id="${own.id}"] .g-in`, rowsEl); if (inp) inp.value = own.text; }
      syncScope(); poiCache.key = ''; redraw(); geo.recompute();
    };
    rng.addEventListener('input', () => set(+rng.value)); rng.addEventListener('change', commit);
    val.addEventListener('change', () => { const x = parseFloat(val.value); if (isFinite(x)) { if (x < v.min) { v.min = x; lo.value = x; rng.min = x; } if (x > v.max) { v.max = x; hi.value = x; rng.max = x; } set(x); commit(); } });
    lo.addEventListener('change', () => { const x = parseFloat(lo.value); if (isFinite(x) && x < v.max) { v.min = x; rng.min = x; fill(); } });
    hi.addEventListener('change', () => { const x = parseFloat(hi.value); if (isFinite(x) && x > v.min) { v.max = x; rng.max = x; fill(); } });
    let timer = null, dir = 1;
    const play = h('button', { class: 'g-play', type: 'button', 'aria-label': 'Animate ' + name, html: PX.icon('play', 14), onclick: () => {
      if (timer) { cancelAnimationFrame(timer); timer = null; play.innerHTML = PX.icon('play', 14); return; }
      play.innerHTML = PX.icon('pause', 14);
      const tickf = () => { let x = +v.value + dir * (v.max - v.min) / 300; if (x >= v.max) { x = v.max; dir = -1; } if (x <= v.min) { x = v.min; dir = 1; } set(x); timer = requestAnimationFrame(tickf); };
      tickf();
    } });
    fill();
    return h('div', { class: 'g-sl', 'data-name': name }, h('div', { class: 'g-sl-top' }, h('span', { class: 'g-vn' }, name + ' ='), val, play), h('div', { class: 'g-sl-bar' }, lo, rng, hi));
  }
  function addSlider(name, r) {
    G.vars[name] = { value: 1, min: -10, max: 10, step: 0.1, owner: r.id };
    changed(true);
  }

  /* ---------- geometry rows (live algebra ↔ geometry link) ---------- */
  function renderGeoRows() {
    let box = $('#g-geo', rowsEl.parentNode);
    const list = geo.describe();
    if (!list.length) { if (box) box.remove(); return; }
    if (!box) { box = h('div', { id: 'g-geo', class: 'g-geo' }, h('div', { class: 'g-geo-h' }, 'Geometry')); rowsEl.after(box); }
    const have = $$('.g-grow', box).map((e) => e.dataset.id).join(',');
    if (have !== list.map((l) => l.id).join(',')) {
      $$('.g-grow', box).forEach((e) => e.remove());
      list.forEach((l) => box.append(h('div', { class: 'g-grow', 'data-id': l.id, onclick: () => { geo.selId = l.id; redraw(); } }, h('i', { class: 'dot', style: { background: l.color } }), l.free
        ? h('input', { class: 'g-gin', value: l.text, 'aria-label': 'Point', onchange: (e) => { if (geo.setPointFromText(l.id, e.target.value)) { commit(); redraw(); } renderGeoRows(); } })
        : h('span', { class: 'g-gt' }, l.text))));
    } else {
      list.forEach((l) => { const row = $(`.g-grow[data-id="${l.id}"]`, box), t = $('.g-gin,.g-gt', row); if (t && document.activeElement !== t) { if (t.tagName === 'INPUT') t.value = l.text; else t.textContent = l.text; } });
    }
  }

  /* ======================= keypad ======================= */
  const KEYS = {
    '123': [['x', 'x'], ['7', '7'], ['8', '8'], ['9', '9'], ['÷', '/'], ['y', 'y'], ['4', '4'], ['5', '5'], ['6', '6'], ['×', '*'], ['a', 'a'], ['1', '1'], ['2', '2'], ['3', '3'], ['−', '-'], ['b', 'b'], ['0', '0'], ['.', '.'], [',', ','], ['+', '+'], ['(', '()', 1], [')', ')'], ['=', '='], ['<', '<'], ['>', '>'], ['≤', '<='], ['≥', '>='], ['x²', '^2'], ['xⁿ', '^'], ['⌫', 'BACK']],
    trig: [['sin', 'sin(', 0, 'sin()'], ['cos', 'cos('], ['tan', 'tan('], ['csc', 'csc('], ['sec', 'sec('], ['cot', 'cot('], ['sin⁻¹', 'asin('], ['cos⁻¹', 'acos('], ['tan⁻¹', 'atan('], ['sinh', 'sinh('], ['cosh', 'cosh('], ['tanh', 'tanh('], ['θ', 'theta'], ['π', 'pi'], ['t', 't'], ['r', 'r'], ['(', '()', 1], [')', ')'], ['⌫', 'BACK']],
    calc: [['d/dx', 'deriv()', 1], ['∫', 'int(,0,1)', 7], ['Σ', 'sum(,i,1,10)', 9], ['f′', "'"], ['ln', 'ln()', 1], ['log', 'log()', 1], ['eˣ', 'e^'], ['10ˣ', '10^'], ['x²', '^2'], ['xⁿ', '^'], ['1/x', '1/'], ['n!', '!'], ['mod', 'mod(,)', 2], ['min', 'min(,)', 2], ['max', 'max(,)', 2], ['nCr', 'nCr(,)', 2], ['{ }', '{}', 1], ['(', '()', 1], [')', ')'], ['⌫', 'BACK']],
    more: [['|x|', 'abs()', 1], ['√', 'sqrt()', 1], ['ⁿ√', 'nthroot(,)', 2], ['∛', 'cbrt()', 1], ['floor', 'floor()', 1], ['ceil', 'ceil()', 1], ['round', 'round()', 1], ['sign', 'sign()', 1], ['π', 'pi'], ['e', 'e'], ['τ', 'tau'], ['θ', 'theta'], ['x', 'x'], ['y', 'y'], ['t', 't'], ['a', 'a'], ['b', 'b'], ['k', 'k'], ['(', '()', 1], [')', ')'], ['⌫', 'BACK']],
  };
  const KEY_TABS = [['123', '123'], ['trig', 'Trig'], ['calc', 'Calculus'], ['more', 'Roots · abs · π']];
  let keyTab = '123';
  function buildKeypad() {
    keypad.innerHTML = '';
    const tabs = h('div', { class: 'kp-tabs' }, KEY_TABS.map(([id, l]) => h('button', { class: 'kp-tab' + (id === keyTab ? ' on' : ''), type: 'button', onmousedown: (e) => e.preventDefault(), onclick: () => { keyTab = id; buildKeypad(); } }, l)),
      h('button', { class: 'kp-hide', type: 'button', 'aria-label': 'Hide keypad', html: PX.icon('chevR', 36), onmousedown: (e) => e.preventDefault(), onclick: () => showKeypad(false) }));
    const grid = h('div', { class: 'kp-grid kp-' + keyTab });
    KEYS[keyTab].forEach(([label, ins, back]) => grid.append(h('button', { class: 'kp-key' + (label === '⌫' ? ' fn' : /^[0-9.]$/.test(label) ? ' num' : ''), type: 'button', onmousedown: (e) => e.preventDefault(), onclick: () => keyInsert(ins, back || 0) }, label)));
    keypad.append(tabs, grid);
  }
  function showKeypad(on) { keypad.classList.toggle('open', on); }
  function keyInsert(ins, back) {
    const inp = $(`.g-row[data-id="${G.active}"] .g-in`, rowsEl) || document.activeElement;
    if (!inp || inp.tagName !== 'INPUT') return;
    inp.focus();
    if (ins === 'BACK') {
      const s = inp.selectionStart, t = inp.selectionEnd;
      if (s !== t) inp.setRangeText('', s, t, 'end'); else if (s > 0) inp.setRangeText('', s - 1, s, 'end');
    } else {
      const s = inp.selectionStart, t = inp.selectionEnd;
      inp.setRangeText(ins, s, t, 'end');
      const p = inp.selectionStart - back; inp.setSelectionRange(p, p);
    }
    inp.dispatchEvent(new Event('input'));
  }

  /* ======================= history & change flow ======================= */
  function snapshot() {
    return JSON.stringify({
      rows: G.rows.map((r) => ({ text: r.text, hidden: r.hidden, kind: r.kind, n: r.n, xs: r.xs, ys: r.ys, id: r.id, color: r.color })),
      vars: G.vars, geo: geo.snapshot(), view: { ...V },
    });
  }
  function commit() {
    G.hist = G.hist.slice(0, G.hi + 1); const s = snapshot();
    if (G.hist[G.hist.length - 1] !== s) { G.hist.push(s); if (G.hist.length > 100) G.hist.shift(); G.hi = G.hist.length - 1; }
    PX.app && PX.app.changed();
  }
  function restore(json) {
    const d = JSON.parse(json);
    G.rows = d.rows.map((r) => ({ ...newRow(r.text), ...r, a: null })); G.vars = d.vars;
    rowSeq = Math.max(rowSeq, ...G.rows.map((r) => r.id), 0);
    geo.restore(d.geo); Object.assign(V, d.view);
    renderRows(); changed(false, true);
  }
  function undo() { if (G.hi > 0) { G.hi--; restore(G.hist[G.hi]); } }
  function redo() { if (G.hi < G.hist.length - 1) { G.hi++; restore(G.hist[G.hi]); } }
  /** Re-analyse and redraw. `structure` = true also refreshes every row's UI and history. */
  function changed(structure, skipUI) {
    poiCache.key = '';
    analyzeAll();
    if (!skipUI) G.rows.forEach(updateRowUI);
    if (structure) commit();
    redraw(); PX.app && PX.app.changed();
  }

  /* ======================= settings popover ======================= */
  function openSettings(btn) {
    const old = $('#g-settings'); if (old) { old.remove(); return; }
    const tog = (label, key) => { const b = h('button', { class: 'dg-tog' + (G.set[key] ? ' on' : ''), type: 'button', role: 'switch', onclick: () => { G.set[key] = !G.set[key]; b.classList.toggle('on', G.set[key]); poiCache.key = ''; redraw(); } }, h('span', { class: 'knob' }), h('span', { class: 'tl' }, label)); return b; };
    const range = (id, label, get, set) => h('label', { class: 'rg' }, label, h('input', { type: 'text', value: +get().toFixed(4), 'aria-label': label, onchange: (e) => { const v = parseFloat(e.target.value); if (isFinite(v)) { set(v); redraw(); } } }));
    const ang = h('div', { class: 'seg' }, [['rad', 'Radians'], ['deg', 'Degrees']].map(([id, l]) => h('button', { class: (G.set.deg === (id === 'deg') ? 'on' : ''), type: 'button', onclick: (e) => { G.set.deg = id === 'deg'; $$('button', ang).forEach((b) => b.classList.remove('on')); e.target.classList.add('on'); changed(false); } }, l)));
    const box = h('div', { id: 'g-settings', class: 'g-settings glass' },
      h('div', { class: 'pop-head' }, h('span', { class: 'pop-title' }, 'GRAPH SETTINGS'), h('button', { class: 'pop-x', 'aria-label': 'Close', html: PX.icon('close', 40), onclick: () => box.remove() })),
      tog('Grid', 'grid'), tog('Minor grid', 'minor'), tog('Axis numbers', 'nums'), tog('Points of interest', 'poi'),
      h('div', { class: 'pop-lab' }, 'Angle unit'), ang,
      h('div', { class: 'pop-lab' }, 'Window'),
      h('div', { class: 'rgs' },
        range('xmin', 'x min', () => wx(0), (v) => { const x1 = wx(W); V.k = W / (x1 - v); V.cx = (v + x1) / 2; }),
        range('xmax', 'x max', () => wx(W), (v) => { const x0 = wx(0); V.k = W / (v - x0); V.cx = (v + x0) / 2; }),
        range('ymin', 'y min', () => wy(H), (v) => { const y1 = wy(0); V.cy = (v + y1) / 2; }),
        range('ymax', 'y max', () => wy(0), (v) => { const y0 = wy(H); V.cy = (v + y0) / 2; })),
      h('button', { class: 'dg-btn wide', type: 'button', onclick: () => { if (PX.wb) { const c = GR.snapshot(); PX.app.setWorkspace('whiteboard'); PX.wb.insertImage && PX.wb.insertImage(c); } } }, 'Send snapshot to Whiteboard'));
    root.append(box);
    const away = (e) => { if (!box.contains(e.target) && !btn.contains(e.target)) { box.remove(); document.removeEventListener('pointerdown', away, true); } };
    setTimeout(() => document.addEventListener('pointerdown', away, true), 0);
  }

  /* ======================= init & public API ======================= */
  GR.init = function () {
    root = $('#ws-graph'); cv = $('#g-canvas'); ctx = cv.getContext('2d'); layer = $('#g-layer'); rowsEl = $('#g-rows'); keypad = $('#g-keypad'); tipEl = $('#g-tip'); hintEl = $('#g-hint');
    geo = GR.geo = new PX.Geo({
      yUp: true, unit: 1, unitName: '', geoColor: '#000455', box: layer,
      toScreen: (x, y) => [sx(x), sy(y)], fromScreen: (px, py) => [wx(px), wy(py)], ppu: () => V.k, size: () => [W, H],
      snapExtra: (x, y, tol) => {                                          // integer grid points and the axes
        const gx = Math.round(x), gy = Math.round(y);
        if (Math.hypot((gx - x) * V.k, (gy - y) * V.k) < tol * 0.8) return { kind: 'grid', x: gx, y: gy, label: `(${gx}, ${gy})` };
        if (Math.abs(y) * V.k < tol * 0.6) return { kind: 'axis', x, y: 0, label: 'On x-axis' };
        if (Math.abs(x) * V.k < tol * 0.6) return { kind: 'axis', x: 0, y, label: 'On y-axis' };
        return null;
      },
      changed: () => { redraw(); renderGeoRows(); }, commit, shake: () => { root.classList.remove('shake'); void root.offsetWidth; root.classList.add('shake'); },
      toolReset: () => { const l = $('#g-tools .tl-grid') && $('#g-tools'); l && l.sync && l.sync(); },
    });
    geo.hintEl = hintEl;
    G.rows = [newRow(), newRow()]; G.active = G.rows[0].id;
    renderRows(); buildKeypad();
    const tl = $('#g-tools'); PX.Geo.buildToolList(tl, geo, () => {});
    $('#g-add').onclick = () => addRow('', null, true);
    $('#g-collapse').onclick = () => root.classList.toggle('collapsed');
    $$('[data-gtab]', root).forEach((b) => b.addEventListener('click', () => setTab(b.dataset.gtab)));
    $('#g-undo').onclick = () => (G.tab === 'tools' || true) && undo(); $('#g-redo').onclick = redo;
    $('#g-zin').onclick = () => zoomAt(W / 2, H / 2, 1.3); $('#g-zout').onclick = () => zoomAt(W / 2, H / 2, 1 / 1.3);
    $('#g-home').onclick = () => { Object.assign(V, { cx: 0, cy: 0, k: 110 }); redraw(); };
    $('#g-full').onclick = () => { root.classList.toggle('g-max'); try { if (root.classList.contains('g-max') && root.requestFullscreen) root.requestFullscreen().catch(() => {}); else if (document.fullscreenElement) document.exitFullscreen(); } catch (e) { /* ignore */ } setTimeout(resize, 60); };
    $('#g-gear').onclick = (e) => openSettings(e.currentTarget);
    bindCanvas();
    new ResizeObserver(resize).observe($('#g-stage'));
    document.addEventListener('keydown', (e) => {
      if (!PX.app.isVisible('graph') || (PX.app.focus !== 'graph' && PX.app.isVisible('whiteboard'))) return;
      if (/input|textarea|select/i.test(e.target.tagName)) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); return; }
      if (G.tab === 'tools' && geo.key(e)) { e.preventDefault(); renderGeoRows(); }
    });
    root.addEventListener('pointerdown', () => { PX.app.focus = 'graph'; }, true);
    changed(false); commit();
  };
  function setTab(t) {
    G.tab = t; geo.cancel();
    $$('[data-gtab]', root).forEach((b) => b.classList.toggle('on', b.dataset.gtab === t));
    root.classList.toggle('tab-tools', t === 'tools'); root.classList.remove('collapsed');
    if (t !== 'tools') geo.setTool('move'); else { geo.setTool(geo.tool); const l = $('#g-tools'); l.sync && l.sync(); }
    showKeypad(false); redraw();
  }
  function resize() {
    const r = $('#g-stage').getBoundingClientRect(); if (!r.width) return;
    dpr = window.devicePixelRatio || 1; W = r.width; H = r.height;
    cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); cv.style.width = W + 'px'; cv.style.height = H + 'px';
    redraw();
  }
  GR.resize = resize; GR.show = () => { setTimeout(resize, 0); };
  GR.addExpression = (text) => {
    let r = G.rows.find((q) => !q.text && q.kind === 'expr');
    if (!r) r = addRow('', null, false);
    r.text = text; renderRows(); changed(true);
  };
  GR.test = (text) => { analyzeAll(); const a = M.analyze(text, { vars: defs.vars, fns: defs.fns, fnTable: defs.fnTable }); return a && a.ok ? a.kind : null; };
  GR.snapshot = () => { const c = document.createElement('canvas'); c.width = cv.width; c.height = cv.height; c.getContext('2d').drawImage(cv, 0, 0); return c; };
  GR.exportPNG = () => new Promise((res) => { draw(); cv.toBlob(res, 'image/png'); });
  GR.serialize = () => ({ rows: G.rows.map((r) => ({ text: r.text, hidden: r.hidden, kind: r.kind, n: r.n, xs: r.xs, ys: r.ys, color: r.color })), vars: Object.fromEntries(Object.entries(G.vars).map(([k, v]) => [k, { value: v.value, min: v.min, max: v.max, step: v.step, ownerIdx: G.rows.findIndex((r) => r.id === v.owner) }])), geo: JSON.parse(geo.snapshot()), view: { ...V }, set: G.set });
  GR.load = (d) => {
    if (!d || !d.rows) return;
    G.rows = d.rows.map((r) => ({ ...newRow(r.text), ...r, a: null, id: ++rowSeq }));
    if (!G.rows.length) G.rows = [newRow(), newRow()];
    G.vars = {}; Object.entries(d.vars || {}).forEach(([k, v]) => { const own = G.rows[v.ownerIdx]; if (own) G.vars[k] = { value: v.value, min: v.min, max: v.max, step: v.step, owner: own.id, keep: true }; });
    Object.assign(G.set, d.set || {}); Object.assign(V, d.view || {});
    geo.load(d.geo || { objs: [], seq: 0, lab: 0, plab: 0 });
    G.active = G.rows[0].id; renderRows(); changed(false); G.hist = []; G.hi = -1; commit();
  };
})();
