/* ==========================================================================
   PLOTTX · geo.js
   Dynamic-geometry engine shared by the Whiteboard (Geometry → Tools) and the
   Graph Calculator (Tools).  Objects form a dependency graph: every object is
   recomputed from its definition each time something moves, so dragging a free
   point updates midpoints, intersections, tangents, transforms ... live.

   The engine is host-agnostic.  A host supplies:
     yUp            true when world y points up (graph), false for screen-like worlds
     toScreen(x,y)  world → [sx,sy]          fromScreen(sx,sy)  screen → [x,y]
     ppu()          screen pixels per world unit
     unit, unitName world → displayed measure (cm for the whiteboard, 1 for the graph)
     snapExtra()    optional extra snap (axes / grid)
     box            element that hosts floating inline inputs
     changed()      request a redraw        commit()  an undoable step finished
   ========================================================================== */
(function () {
  'use strict';
  const PX = (window.PX = window.PX || {});

  /* keys inside an object definition that hold references to other objects */
  const REF = new Set(['a', 'b', 'c', 'p', 'v', 'l', 'o', 'src', 'pts', 's', 'poly', 'q']);
  const NAVY = '#000455';
  const TAU = Math.PI * 2;

  /* ---------- tool catalogue (also drives the tool list UI, in the order of Frame 11) ---------- */
  const SECTIONS = [
    ['BASIC TOOLS', [['move', 'Move'], ['point', 'Point'], ['segment', 'Segment'], ['line', 'Line'], ['polygon', 'Polygon'], ['circleC', 'Circle with<br>Center']]],
    ['CONSTRUCTION', [['midpoint', 'Midpoint'], ['perpLine', 'Perp.<br>Line'], ['perpBis', 'Perp.<br>Bisector'], ['parallel', 'Parallel<br>Line'], ['angBis', 'Angle<br>Bisector'], ['tangent', 'Tangent']]],
    ['MEASURE', [['angle', 'Angle'], ['angleSize', 'Angle with<br>given Size'], ['distance', 'Distance<br>or Length'], ['area', 'Area']]],
    ['LINES', [['segment', 'Segment'], ['segSize', 'Segment with<br>given Size'], ['line', 'Line'], ['ray', 'Ray'], ['vector', 'Vector']]],
    ['CIRCLES', [['circleC', 'Circle with<br>Center'], ['circleR', 'Circle: Center<br>&amp; Radius'], ['compass', 'Compass'], ['semicircle', 'Semicircle'], ['sector', 'Circular<br>Sector']]],
    ['POLYGONS', [['polygon', 'Polygon'], ['regular', 'Regular<br>Polygon']]],
    ['TRANSFORM', [['translate', 'Translate<br>by Vector'], ['rotate', 'Rotate<br>around point'], ['reflLine', 'Reflect<br>about line'], ['reflPoint', 'Reflect<br>about point'], ['dilate', 'Dilate<br>from point']]],
    ['MEDIA', [['image', 'Image']]],
  ];
  /* steps: pt = point, ptseg = point or segment, pl = point+line (any order), pc = point+circle,
     ln = line-like, circ = circle, poly = polygon, obj = any object, vec = vector. */
  const TOOLS = {
    move: { hint: 'Drag points or objects. Drag empty space to pan.' },
    point: { hint: 'Click to place a point. Click on an object to attach it.' },
    segment: { steps: ['pt', 'pt'], hints: ['Select the first point', 'Select the second point'] },
    line: { steps: ['pt', 'pt'], hints: ['Select the first point', 'Select a second point on the line'] },
    ray: { steps: ['pt', 'pt'], hints: ['Select the start point', 'Select a point on the ray'] },
    vector: { steps: ['pt', 'pt'], hints: ['Select the tail', 'Select the tip'] },
    polygon: { poly: true, hints: ['Select the first vertex', 'Select the next vertex (click the first point or press Enter to close)'] },
    circleC: { steps: ['pt', 'pt'], hints: ['Select the center', 'Select a point on the circle'] },
    midpoint: { steps: ['ptseg', 'pt'], hints: ['Select a segment, or the first point', 'Select the second point'] },
    perpLine: { steps: ['pl', 'pl'], hints: ['Select a point or a line', 'Now select the line (or the point)'] },
    perpBis: { steps: ['ptseg', 'pt'], hints: ['Select a segment, or the first point', 'Select the second point'] },
    parallel: { steps: ['pl', 'pl'], hints: ['Select a point or a line', 'Now select the line (or the point)'] },
    angBis: { steps: ['pt', 'pt', 'pt'], hints: ['Select a point on the first arm', 'Select the vertex', 'Select a point on the second arm'] },
    tangent: { steps: ['pc', 'pc'], hints: ['Select a point or a circle', 'Now select the circle (or the point)'] },
    angle: { steps: ['pt', 'pt', 'pt'], hints: ['Select a point on the first arm', 'Select the vertex', 'Select a point on the second arm'] },
    angleSize: { steps: ['pt', 'pt'], ask: { label: 'Angle (°)', def: '45' }, hints: ['Select a point on the first arm', 'Select the vertex'] },
    distance: { steps: ['ptseg', 'pt'], hints: ['Select two points or a segment', 'Select the second point'] },
    area: { steps: ['poly'], hints: ['Select a polygon'] },
    segSize: { steps: ['pt'], ask: { label: 'Length', def: '3' }, hints: ['Select the start point'] },
    circleR: { steps: ['pt'], ask: { label: 'Radius', def: '2' }, hints: ['Select the center'] },
    compass: { steps: ['pt', 'pt', 'pt'], hints: ['Select the first end of the radius', 'Select the second end of the radius', 'Select the center'] },
    semicircle: { steps: ['pt', 'pt'], hints: ['Select the first end of the diameter', 'Select the second end'] },
    sector: { steps: ['pt', 'pt', 'pt'], hints: ['Select the center', 'Select the start point', 'Select the end direction'] },
    regular: { steps: ['pt', 'pt'], ask: { label: 'Vertices', def: '5' }, hints: ['Select the first vertex', 'Select the second vertex'] },
    translate: { steps: ['obj', 'vec'], hints: ['Select the object to translate', 'Select the translation vector'] },
    rotate: { steps: ['obj', 'pt'], ask: { label: 'Angle (°)', def: '90' }, hints: ['Select the object to rotate', 'Select the center of rotation'] },
    reflLine: { steps: ['obj', 'ln'], hints: ['Select the object to reflect', 'Select the mirror line'] },
    reflPoint: { steps: ['obj', 'pt'], hints: ['Select the object to reflect', 'Select the center point'] },
    dilate: { steps: ['obj', 'pt'], ask: { label: 'Factor', def: '2' }, hints: ['Select the object to dilate', 'Select the center of dilation'] },
    image: { hint: 'Choose an image to place on the canvas.' },
  };

  /* ---------- small geometry helpers ---------- */
  const dist = (a, b, c, d) => Math.hypot(c - a, d - b);
  const isLine = (o) => o && (o.type === 'seg' || o.type === 'line' || o.type === 'ray' || o.type === 'vec' || o.type === 'xline');
  const bounded = (o) => o.type === 'seg' || o.type === 'vec';
  const isRay = (o) => o.type === 'ray';
  const nice = (n) => (Math.abs(n) < 1e-9 ? '0' : String(+n.toFixed(2)).replace('-', '−'));

  PX.Geo = class Geo {
    constructor(host) {
      this.host = host;
      this.store = { objs: [], seq: 0, lab: 0, plab: 0 };
      this.tool = 'move';
      this.picks = [];            // objects chosen so far for the active tool
      this.created = [];          // points created during the pending construction (rolled back on cancel)
      this.hoverId = null;
      this.selId = null;
      this.mouse = null;          // last pointer position [sx,sy]
      this.snap = null;           // current snap candidate
      this.drag = null;
      this.hintEl = null;
      this.reindex();
    }

    /* ======================= store ======================= */
    reindex() { this.by = new Map(this.store.objs.map((o) => [o.id, o])); }
    get(id) { return this.by.get(id); }
    load(store) { this.store = store || { objs: [], seq: 0, lab: 0, plab: 0 }; this.reindex(); this.cancel(); this.recompute(); }
    snapshot() { return JSON.stringify(this.store, (k, v) => (k[0] === '_' ? undefined : v)); }
    restore(json) { this.load(JSON.parse(json)); }
    isEmpty() { return !this.store.objs.length; }

    add(o) {
      o.id = ++this.store.seq;
      o.color = o.color || this.host.geoColor || NAVY;
      if (o.type === 'pt' && o.label === undefined) o.label = this.nextPointLabel();
      this.store.objs.push(o);
      this.by.set(o.id, o);
      this.computeOne(o);
      return o;
    }
    nextPointLabel() {
      const n = this.store.plab++, L = String.fromCharCode(65 + (n % 26));
      return n < 26 ? L : L + Math.floor(n / 26);
    }
    /** ids that an object depends on (walks nested definitions) */
    refsOf(o) {
      const out = [];
      const walk = (x) => {
        if (!x || typeof x !== 'object') return;
        for (const k in x) {
          if (k[0] === '_' || k === 'id') continue;
          const v = x[k];
          if (REF.has(k)) { Array.isArray(v) ? out.push(...v) : out.push(v); }
          else if (v && typeof v === 'object' && !Array.isArray(v)) walk(v);
        }
      };
      walk(o);
      return out.filter((n) => typeof n === 'number');
    }
    /** delete an object and everything that depends on it */
    remove(id) {
      const dead = new Set([id]);
      let grew = true;
      while (grew) {
        grew = false;
        this.store.objs.forEach((o) => {
          if (!dead.has(o.id) && this.refsOf(o).some((r) => dead.has(r))) { dead.add(o.id); grew = true; }
        });
      }
      this.store.objs = this.store.objs.filter((o) => !dead.has(o.id));
      this.reindex();
      if (dead.has(this.selId)) this.selId = null;
      this.recompute();
      return dead;
    }
    deleteSelected() {
      if (this.selId == null) return false;
      this.remove(this.selId); this.host.commit(); this.host.changed(); return true;
    }
    clearAll() { this.store.objs = []; this.store.seq = 0; this.store.plab = 0; this.reindex(); this.cancel(); }

    /* ======================= computation ======================= */
    recompute() { this.store.objs.forEach((o) => this.computeOne(o)); }
    pt(id) { const o = this.by.get(id); return o && o._g && o.type === 'pt' ? o._g : null; }

    computeOne(o) {
      o._g = null;
      const P = (id) => this.pt(id);
      const A = (dx, dy) => Math.atan2(this.host.yUp ? dy : -dy, dx);   // visual counter-clockwise angle
      switch (o.type) {
        case 'pt': o._g = this.computePoint(o); break;
        case 'seg': case 'line': case 'ray': case 'vec': {
          const a = P(o.a), b = P(o.b);
          if (a && b) o._g = { x1: a.x, y1: a.y, x2: b.x, y2: b.y };
          break;
        }
        case 'xline': o._g = this.computeXLine(o); break;
        case 'circ': {
          const c = P(o.c); if (!c) break;
          let r = null;
          if (o.p != null) { const p = P(o.p); if (p) r = dist(c.x, c.y, p.x, p.y); }
          else if (o.rab) { const a = P(o.rab[0]), b = P(o.rab[1]); if (a && b) r = dist(a.x, a.y, b.x, b.y); }
          else r = o.r;
          if (r != null) o._g = { cx: c.x, cy: c.y, r };
          break;
        }
        case 'semi': {
          const a = P(o.a), b = P(o.b); if (!a || !b) break;
          const cx = (a.x + b.x) / 2, cy = (a.y + b.y) / 2, a0 = A(a.x - cx, a.y - cy);
          o._g = { cx, cy, r: dist(a.x, a.y, b.x, b.y) / 2, a0, a1: a0 + Math.PI };
          break;
        }
        case 'sect': {
          const c = P(o.c), a = P(o.a), b = P(o.b); if (!c || !a || !b) break;
          const a0 = A(a.x - c.x, a.y - c.y); let a1 = A(b.x - c.x, b.y - c.y);
          while (a1 <= a0) a1 += TAU;
          o._g = { cx: c.x, cy: c.y, r: dist(c.x, c.y, a.x, a.y), a0, a1, sector: true };
          break;
        }
        case 'poly': {
          const pts = o.pts.map(P);
          if (pts.every(Boolean)) o._g = { pts: pts.map((p) => [p.x, p.y]) };
          break;
        }
        case 'ang': {
          const a = P(o.a), v = P(o.v), b = P(o.b); if (!a || !v || !b) break;
          const a0 = A(a.x - v.x, a.y - v.y); let a1 = A(b.x - v.x, b.y - v.y);
          while (a1 < a0) a1 += TAU;
          o._g = { vx: v.x, vy: v.y, a0, a1, deg: ((a1 - a0) * 180) / Math.PI };
          break;
        }
        case 'dist': {
          const a = P(o.a), b = P(o.b);
          if (a && b) o._g = { x1: a.x, y1: a.y, x2: b.x, y2: b.y, len: dist(a.x, a.y, b.x, b.y) * this.host.unit };
          break;
        }
        case 'area': {
          const poly = this.by.get(o.poly);
          if (poly && poly._g) {
            const p = poly._g.pts; let s = 0;
            for (let i = 0; i < p.length; i++) { const q = p[(i + 1) % p.length]; s += p[i][0] * q[1] - q[0] * p[i][1]; }
            const cx = p.reduce((t, q) => t + q[0], 0) / p.length, cy = p.reduce((t, q) => t + q[1], 0) / p.length;
            o._g = { area: Math.abs(s / 2) * this.host.unit * this.host.unit, cx, cy };
          }
          break;
        }
        case 'img': o._g = { x: o.x, y: o.y, w: o.w, h: o.h }; break;
      }
    }

    computePoint(o) {
      const P = (id) => this.pt(id);
      if (!o.def) return { x: o.x, y: o.y };
      const d = o.def;
      switch (d.k) {
        case 'mid': { const a = P(d.a), b = P(d.b); return a && b ? { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } : null; }
        case 'mid2': { const s = this.by.get(d.s); return s && s._g ? { x: (s._g.x1 + s._g.x2) / 2, y: (s._g.y1 + s._g.y2) / 2 } : null; }
        case 'inter': {
          const a = this.by.get(d.a), b = this.by.get(d.b);
          if (!a || !b || !a._g || !b._g) return null;
          return this.intersect(a, b)[d.i] || null;
        }
        case 'on': {
          const t = this.by.get(d.o); if (!t || !t._g) return null;
          const g = t._g;
          if (isLine(t)) return { x: g.x1 + (g.x2 - g.x1) * d.t, y: g.y1 + (g.y2 - g.y1) * d.t };
          if (t.type === 'circ') return this.onCircle(g, d.t);
          return null;
        }
        case 'regv': {                                   // j-th vertex of a regular n-gon built on side a→b
          const a = P(d.a), b = P(d.b); if (!a || !b) return null;
          const sgn = this.host.yUp ? 1 : -1, phi = (TAU / d.n) * sgn;
          let x = a.x, y = a.y, sx = b.x - a.x, sy = b.y - a.y;
          for (let m = 0; m < d.j; m++) {
            x += sx; y += sy;
            const c = Math.cos(phi), s = Math.sin(phi);
            [sx, sy] = [sx * c - sy * s, sx * s + sy * c];
          }
          return { x, y };
        }
        case 'tr': {
          const s = P(d.src); if (!s) return null;
          const tf = d.tf, sgn = this.host.yUp ? 1 : -1;
          switch (tf.k) {
            case 'translate': { const v = this.by.get(tf.v); return v && v._g ? { x: s.x + v._g.x2 - v._g.x1, y: s.y + v._g.y2 - v._g.y1 } : null; }
            case 'rotate': {
              const c = P(tf.c); if (!c) return null;
              const th = (tf.ang * Math.PI / 180) * sgn, cs = Math.cos(th), sn = Math.sin(th);
              const dx = s.x - c.x, dy = s.y - c.y;
              return { x: c.x + dx * cs - dy * sn, y: c.y + dx * sn + dy * cs };
            }
            case 'reflL': {
              const l = this.by.get(tf.l); if (!l || !l._g) return null;
              const g = l._g, dx = g.x2 - g.x1, dy = g.y2 - g.y1, L2 = dx * dx + dy * dy;
              if (!L2) return null;
              const t = ((s.x - g.x1) * dx + (s.y - g.y1) * dy) / L2, fx = g.x1 + t * dx, fy = g.y1 + t * dy;
              return { x: 2 * fx - s.x, y: 2 * fy - s.y };
            }
            case 'reflP': { const c = P(tf.p); return c ? { x: 2 * c.x - s.x, y: 2 * c.y - s.y } : null; }
            case 'dil': { const c = P(tf.c); return c ? { x: c.x + (s.x - c.x) * tf.f, y: c.y + (s.y - c.y) * tf.f } : null; }
          }
        }
      }
      return null;
    }
    onCircle(g, ang) {
      const s = this.host.yUp ? 1 : -1;
      return { x: g.cx + g.r * Math.cos(ang), y: g.cy + s * g.r * Math.sin(ang) };
    }

    computeXLine(o) {
      const P = (id) => this.pt(id), d = o.def;
      const L = (id) => { const l = this.by.get(id); return l && l._g ? l._g : null; };
      const mk = (x, y, dx, dy) => ({ x1: x, y1: y, x2: x + dx, y2: y + dy });
      switch (d.k) {
        case 'perp': { const p = P(d.p), l = L(d.l); return p && l ? mk(p.x, p.y, -(l.y2 - l.y1), l.x2 - l.x1) : null; }
        case 'par': { const p = P(d.p), l = L(d.l); return p && l ? mk(p.x, p.y, l.x2 - l.x1, l.y2 - l.y1) : null; }
        case 'pbis': {
          let a, b;
          if (d.s != null) { const s = L(d.s); if (!s) return null; a = { x: s.x1, y: s.y1 }; b = { x: s.x2, y: s.y2 }; }
          else { a = P(d.a); b = P(d.b); }
          return a && b ? mk((a.x + b.x) / 2, (a.y + b.y) / 2, -(b.y - a.y), b.x - a.x) : null;
        }
        case 'abis': {
          const a = P(d.a), v = P(d.v), b = P(d.b); if (!a || !v || !b) return null;
          const la = dist(a.x, a.y, v.x, v.y), lb = dist(b.x, b.y, v.x, v.y); if (!la || !lb) return null;
          let dx = (a.x - v.x) / la + (b.x - v.x) / lb, dy = (a.y - v.y) / la + (b.y - v.y) / lb;
          if (Math.hypot(dx, dy) < 1e-9) { dx = -(a.y - v.y); dy = a.x - v.x; }       // straight angle
          return mk(v.x, v.y, dx, dy);
        }
        case 'tang': {
          const p = P(d.p), c = this.by.get(d.c); if (!p || !c || !c._g) return null;
          const g = c._g, dd = dist(p.x, p.y, g.cx, g.cy);
          if (dd < g.r - 1e-9) return null;
          const al = Math.asin(Math.min(1, g.r / dd)) * (d.i ? -1 : 1);
          if (d.i && Math.abs(dd - g.r) < 1e-7) return null;                         // single tangent: hide duplicate
          const ux = (g.cx - p.x) / dd, uy = (g.cy - p.y) / dd, cs = Math.cos(al), sn = Math.sin(al);
          return mk(p.x, p.y, ux * cs - uy * sn, ux * sn + uy * cs);
        }
      }
      return null;
    }

    /* ---------- intersections: returns [pt0, pt1] (null where undefined) ---------- */
    intersect(a, b) {
      if (isLine(a) && isLine(b)) return [this.interLL(a, b)];
      if (isLine(a) && b.type === 'circ') return this.interLC(a, b);
      if (a.type === 'circ' && isLine(b)) return this.interLC(b, a);
      if (a.type === 'circ' && b.type === 'circ') return this.interCC(a, b);
      return [null];
    }
    inRange(o, t) {
      if (bounded(o)) return t >= -1e-9 && t <= 1 + 1e-9;
      if (isRay(o)) return t >= -1e-9;
      return true;
    }
    interLL(a, b) {
      const g = a._g, h = b._g;
      const d1x = g.x2 - g.x1, d1y = g.y2 - g.y1, d2x = h.x2 - h.x1, d2y = h.y2 - h.y1;
      const den = d1x * d2y - d1y * d2x;
      if (Math.abs(den) < 1e-12) return null;
      const t = ((h.x1 - g.x1) * d2y - (h.y1 - g.y1) * d2x) / den;
      const u = ((h.x1 - g.x1) * d1y - (h.y1 - g.y1) * d1x) / den;
      if (!this.inRange(a, t) || !this.inRange(b, u)) return null;
      return { x: g.x1 + t * d1x, y: g.y1 + t * d1y };
    }
    interLC(l, c) {
      const g = l._g, k = c._g, dx = g.x2 - g.x1, dy = g.y2 - g.y1;
      const fx = g.x1 - k.cx, fy = g.y1 - k.cy;
      const A = dx * dx + dy * dy, B = 2 * (fx * dx + fy * dy), C = fx * fx + fy * fy - k.r * k.r;
      const disc = B * B - 4 * A * C;
      if (A < 1e-14 || disc < 0) return [null, null];
      const s = Math.sqrt(disc);
      return [(-B - s) / (2 * A), (-B + s) / (2 * A)].map((t) => (this.inRange(l, t) ? { x: g.x1 + t * dx, y: g.y1 + t * dy } : null));
    }
    interCC(a, b) {
      const g = a._g, h = b._g, d = dist(g.cx, g.cy, h.cx, h.cy);
      if (d < 1e-12 || d > g.r + h.r || d < Math.abs(g.r - h.r)) return [null, null];
      const x = (d * d + g.r * g.r - h.r * h.r) / (2 * d), y = Math.sqrt(Math.max(0, g.r * g.r - x * x));
      const ux = (h.cx - g.cx) / d, uy = (h.cy - g.cy) / d;
      const bx = g.cx + ux * x, by = g.cy + uy * x;
      return [{ x: bx - uy * y, y: by + ux * y }, { x: bx + uy * y, y: by - ux * y }];
    }
    /** every intersection of every pair of curves (used for magnetic snapping) */
    allInters() {
      const cs = this.store.objs.filter((o) => (isLine(o) || o.type === 'circ') && o._g && !o.hidden);
      const out = [];
      for (let i = 0; i < cs.length; i++) for (let j = i + 1; j < cs.length; j++) {
        this.intersect(cs[i], cs[j]).forEach((p, k) => p && out.push({ x: p.x, y: p.y, a: cs[i].id, b: cs[j].id, i: k }));
      }
      return out;
    }

    /* ======================= snapping & picking ======================= */
    /** Magnetic snap: existing points > intersections > midpoints > points on objects > host extras. */
    snapAt(sx, sy, exclude) {
      const h = this.host, [wx, wy] = h.fromScreen(sx, sy), TOL = 12;
      const ex = exclude || new Set();
      const sd = (x, y) => { const p = h.toScreen(x, y); return Math.hypot(p[0] - sx, p[1] - sy); };
      let best = null;
      const consider = (c) => { if (!best || c.d < best.d) best = c; };
      this.store.objs.forEach((o) => {
        if (o.type === 'pt' && o._g && !o.hidden && !ex.has(o.id)) { const d = sd(o._g.x, o._g.y); if (d < TOL) consider({ kind: 'point', id: o.id, x: o._g.x, y: o._g.y, d: d - 4, label: 'Point ' + o.label }); }
      });
      if (best) return best;
      this.allInters().forEach((p) => { const d = sd(p.x, p.y); if (d < TOL) consider({ kind: 'inter', ...p, d, label: 'Intersection' }); });
      if (best) return best;
      this.store.objs.forEach((o) => {
        if (o.type === 'seg' && o._g && !o.hidden) {
          const mx = (o._g.x1 + o._g.x2) / 2, my = (o._g.y1 + o._g.y2) / 2, d = sd(mx, my);
          if (d < TOL) consider({ kind: 'mid', s: o.id, x: mx, y: my, d, label: 'Midpoint' });
        }
      });
      if (best) return best;
      this.store.objs.forEach((o) => {
        if (ex.has(o.id) || o.hidden || !o._g) return;
        const r = this.nearestOn(o, sx, sy);
        if (r && r.d < 9) consider({ kind: 'on', obj: o.id, t: r.t, x: r.x, y: r.y, d: r.d + 3, label: 'On ' + this.nameOf(o) });
      });
      if (best) return best;
      const ext = h.snapExtra && h.snapExtra(wx, wy, TOL);
      if (ext) return { ...ext, d: 0 };
      return { kind: 'free', x: wx, y: wy, d: 0 };
    }
    nameOf(o) { return { seg: 'segment', line: 'line', ray: 'ray', vec: 'vector', xline: 'line', circ: 'circle' }[o.type] || 'object'; }

    /** nearest point on a curve to a screen position -> { x,y (world), t, d (screen px) } */
    nearestOn(o, sx, sy) {
      const h = this.host, g = o._g;
      if (isLine(o)) {
        const a = h.toScreen(g.x1, g.y1), b = h.toScreen(g.x2, g.y2);
        const dx = b[0] - a[0], dy = b[1] - a[1], L2 = dx * dx + dy * dy;
        if (L2 < 1e-9) return null;
        let t = ((sx - a[0]) * dx + (sy - a[1]) * dy) / L2;
        if (bounded(o)) t = PX.clamp(t, 0, 1); else if (isRay(o)) t = Math.max(0, t);
        const px = a[0] + t * dx, py = a[1] + t * dy;
        return { x: g.x1 + (g.x2 - g.x1) * t, y: g.y1 + (g.y2 - g.y1) * t, t, d: Math.hypot(px - sx, py - sy) };
      }
      if (o.type === 'circ') {
        const c = h.toScreen(g.cx, g.cy), rs = g.r * h.ppu(), dd = Math.hypot(sx - c[0], sy - c[1]);
        const ang = Math.atan2(h.yUp ? -(sy - c[1]) : sy - c[1], sx - c[0]);
        const p = this.onCircle(g, ang);
        return { x: p.x, y: p.y, t: ang, d: Math.abs(dd - rs) };
      }
      return null;
    }

    /** Hit-test for pointer interaction. Returns an object or null. */
    pick(sx, sy, kinds) {
      const h = this.host, objs = this.store.objs;
      const ok = (o) => !kinds || kinds.includes(o.type) || (kinds.includes('line') && isLine(o));
      for (let i = objs.length - 1; i >= 0; i--) {                    // points first
        const o = objs[i];
        if (o.type === 'pt' && o._g && !o.hidden && ok(o)) { const p = h.toScreen(o._g.x, o._g.y); if (Math.hypot(p[0] - sx, p[1] - sy) < 11) return o; }
      }
      let best = null, bd = 8;
      objs.forEach((o) => {
        if (o.hidden || !o._g || !ok(o)) return;
        let d = null;
        if (isLine(o) || o.type === 'circ') { const r = this.nearestOn(o, sx, sy); d = r && r.d; }
        else if (o.type === 'semi' || o.type === 'sect') d = this.arcDistance(o, sx, sy);
        else if (o.type === 'poly') d = this.polyEdgeDistance(o, sx, sy);
        else if (o.type === 'ang' || o.type === 'dist' || o.type === 'area') { const l = this.labelPos(o); if (l) { const p = h.toScreen(l.x, l.y); const dd = Math.hypot(p[0] - sx, p[1] - sy); d = dd < 26 ? 0 : null; } }
        if (d != null && d < bd) { bd = d; best = o; }
      });
      if (best) return best;
      for (let i = objs.length - 1; i >= 0; i--) {                    // fills last
        const o = objs[i];
        if (!o._g || o.hidden || !ok(o)) continue;
        if (o.type === 'poly' && this.inPoly(o._g.pts, ...h.fromScreen(sx, sy))) return o;
        if (o.type === 'img') { const [wx, wy] = h.fromScreen(sx, sy), g = o._g; if (wx >= g.x && wx <= g.x + g.w && wy >= g.y && wy <= g.y + g.h) return o; }
      }
      return null;
    }
    inPoly(pts, x, y) {
      let c = false;
      for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
        if ((pts[i][1] > y) !== (pts[j][1] > y) && x < ((pts[j][0] - pts[i][0]) * (y - pts[i][1])) / (pts[j][1] - pts[i][1]) + pts[i][0]) c = !c;
      }
      return c;
    }
    polyEdgeDistance(o, sx, sy) {
      const h = this.host, p = o._g.pts.map((q) => h.toScreen(q[0], q[1]));
      let best = 1e9;
      for (let i = 0; i < p.length; i++) {
        const a = p[i], b = p[(i + 1) % p.length], dx = b[0] - a[0], dy = b[1] - a[1], L2 = dx * dx + dy * dy || 1;
        const t = PX.clamp(((sx - a[0]) * dx + (sy - a[1]) * dy) / L2, 0, 1);
        best = Math.min(best, Math.hypot(a[0] + t * dx - sx, a[1] + t * dy - sy));
      }
      return best;
    }
    arcPoints(g, n = 64) {
      const pts = [], s = this.host.yUp ? 1 : -1;
      for (let i = 0; i <= n; i++) { const a = g.a0 + ((g.a1 - g.a0) * i) / n; pts.push([g.cx + g.r * Math.cos(a), g.cy + s * g.r * Math.sin(a)]); }
      return pts;
    }
    arcDistance(o, sx, sy) {
      const h = this.host; let best = 1e9;
      this.arcPoints(o._g, 48).forEach((p) => { const q = h.toScreen(p[0], p[1]); best = Math.min(best, Math.hypot(q[0] - sx, q[1] - sy)); });
      return best;
    }
    labelPos(o) {
      const g = o._g; if (!g) return null;
      if (o.type === 'dist') return { x: (g.x1 + g.x2) / 2, y: (g.y1 + g.y2) / 2 };
      if (o.type === 'area') return { x: g.cx, y: g.cy };
      if (o.type === 'ang') {
        const m = (g.a0 + g.a1) / 2, s = this.host.yUp ? 1 : -1, r = 38 / this.host.ppu();
        return { x: g.vx + r * Math.cos(m), y: g.vy + s * r * Math.sin(m) };
      }
      return null;
    }

    /* ======================= tool control ======================= */
    setTool(name) {
      this.cancel();
      this.tool = name;
      this.selId = null;
      if (name === 'image') this.pickImage();
      this.updateHint();
      this.host.changed();
    }
    cancel() {
      this.created.forEach((id) => { if (this.by.has(id) && !this.store.objs.some((o) => o.id !== id && this.refsOf(o).includes(id))) this.remove(id); });
      this.created = []; this.picks = []; this.drag = null;
      if (this.inlineBox) { this.inlineBox.remove(); this.inlineBox = null; }
      this.updateHint();
    }
    updateHint() {
      if (!this.hintEl) return;
      const t = TOOLS[this.tool] || {};
      let msg = t.hint || '';
      if (t.hints) msg = t.hints[Math.min(this.picks.length, t.hints.length - 1)] || '';
      this.hintEl.textContent = this.tool === 'move' ? '' : msg;
      this.hintEl.classList.toggle('show', !!msg && this.tool !== 'move');
    }

    /* ---- pointer events (screen coordinates relative to the canvas) ---- */
    down(sx, sy, e) {
      this.mouse = [sx, sy];
      const t = this.tool;
      if (t === 'move') return this.downMove(sx, sy);
      if (t === 'image') { this.pickImage(); return true; }
      if (t === 'point') {
        const s = this.snapAt(sx, sy);
        this.pointFromSnap(s);
        this.host.commit(); this.host.changed();
        return true;
      }
      return this.downConstruct(sx, sy);
    }
    downMove(sx, sy) {
      const o = this.pick(sx, sy);
      this.selId = o ? o.id : null;
      if (!o) { this.host.changed(); return false; }
      const [wx, wy] = this.host.fromScreen(sx, sy);
      this.drag = { o, last: [wx, wy], moved: false };
      this.host.changed();
      return true;
    }
    move(sx, sy) {
      this.mouse = [sx, sy];
      const d = this.drag;
      if (d) {
        const o = d.o, [wx, wy] = this.host.fromScreen(sx, sy);
        if (o.type === 'pt') this.dragPoint(o, sx, sy);
        else if (o.type === 'img') { o.x += wx - d.last[0]; o.y += wy - d.last[1]; }
        else this.dragObject(o, wx - d.last[0], wy - d.last[1]);
        d.last = [wx, wy]; d.moved = true;
        this.recompute(); this.host.changed();
        return;
      }
      const hov = this.tool === 'move' ? this.pick(sx, sy) : null;
      const prevH = this.hoverId;
      this.hoverId = hov ? hov.id : null;
      this.snap = this.tool !== 'move' && TOOLS[this.tool] ? this.snapFor(sx, sy) : null;
      if (this.snap || prevH !== this.hoverId) this.host.changed();
    }
    up() {
      const d = this.drag; this.drag = null;
      if (d && d.moved) this.host.commit();
    }
    dbl(sx, sy) {
      if (this.tool === 'polygon' && this.picks.length >= 3) { this.finishPolygon(); return true; }
      if (this.tool === 'move') {
        const o = this.pick(sx, sy);
        if (o && o.type === 'pt') {
          const p = this.host.toScreen(o._g.x, o._g.y);
          this.inlineBox = PX.inlineInput(this.host.box, p[0] + 12, p[1] + 12, 'Name', o.label, (v) => { o.label = v.trim().slice(0, 8); this.host.commit(); this.host.changed(); });
          return true;
        }
      }
      return false;
    }
    key(e) {
      if (e.key === 'Escape') { this.cancel(); this.host.changed(); return true; }
      if (e.key === 'Enter' && this.tool === 'polygon' && this.picks.length >= 3) { this.finishPolygon(); return true; }
      if ((e.key === 'Delete' || e.key === 'Backspace') && this.selId != null && !/input|textarea/i.test((e.target || {}).tagName || '')) { this.deleteSelected(); return true; }
      return false;
    }

    /** Snap used while a construction tool is active (adds angle hints for second points). */
    snapFor(sx, sy) {
      const s = this.snapAt(sx, sy);
      const t = TOOLS[this.tool];
      if (s.kind === 'free' && t && t.steps && (this.tool === 'segment' || this.tool === 'line' || this.tool === 'ray' || this.tool === 'vector') && this.picks.length === 1) {
        const a = this.by.get(this.picks[0]);
        if (a && a._g) { const r = this.angleSnap(a._g, s); if (r) return r; }
      }
      return s;
    }
    /** Magnetic direction snap: horizontal/vertical/45°, plus ⟂ and ∥ to existing lines. */
    angleSnap(from, s) {
      const h = this.host, dx = s.x - from.x, dy = s.y - from.y, len = Math.hypot(dx, dy);
      if (len < 1e-9) return null;
      const ang = Math.atan2(dy, dx), cands = [];
      for (let k = 0; k < 8; k++) cands.push({ a: (k * Math.PI) / 4, label: k % 2 ? '45°' : k % 4 === 0 ? 'Horizontal' : 'Vertical' });
      this.store.objs.forEach((o) => {
        if (isLine(o) && o._g) {
          const a = Math.atan2(o._g.y2 - o._g.y1, o._g.x2 - o._g.x1);
          cands.push({ a, label: '∥ parallel' }, { a: a + Math.PI, label: '∥ parallel' }, { a: a + Math.PI / 2, label: '⟂ perpendicular' }, { a: a - Math.PI / 2, label: '⟂ perpendicular' });
        }
      });
      let best = null;
      cands.forEach((c) => {
        let d = Math.abs(((ang - c.a + Math.PI * 3) % TAU) - Math.PI);
        if (d < 0.05 && (!best || d < best.d)) best = { d, ...c };   // ≈3°
      });
      if (!best) return null;
      return { kind: 'free', x: from.x + len * Math.cos(best.a), y: from.y + len * Math.sin(best.a), d: 0, label: best.label, angle: true };
    }

    /* ---- construction flow ---- */
    pointFromSnap(s) {
      switch (s.kind) {
        case 'point': return s.id;
        case 'inter': return this.add({ type: 'pt', def: { k: 'inter', a: s.a, b: s.b, i: s.i } }).id;
        case 'mid': return this.add({ type: 'pt', def: { k: 'mid2', s: s.s } }).id;
        case 'on': return this.add({ type: 'pt', def: { k: 'on', o: s.obj, t: s.t } }).id;
        default: return this.add({ type: 'pt', x: s.x, y: s.y }).id;
      }
    }
    downConstruct(sx, sy) {
      const def = TOOLS[this.tool]; if (!def) return false;
      if (def.poly) return this.downPolygon(sx, sy);
      const steps = def.steps, kind = steps[this.picks.length];
      if (!kind) return true;
      let pick = null;
      const flash = () => { this.host.shake && this.host.shake(); };
      if (kind === 'pt') {
        const s = this.snapFor(sx, sy), before = this.store.objs.length;
        const id = this.pointFromSnap(s);
        if (this.store.objs.length > before) this.created.push(id);
        pick = id;
      } else if (kind === 'ptseg' || kind === 'pl' || kind === 'pc') {
        const o = this.pick(sx, sy, kind === 'ptseg' ? ['seg'] : kind === 'pl' ? ['pt', 'line'] : ['pt', 'circ']);
        if (o && o.type !== 'pt') pick = o.id;
        else {
          const s = this.snapAt(sx, sy), before = this.store.objs.length;
          if (o && o.type === 'pt') pick = o.id;
          else { pick = this.pointFromSnap(s); if (this.store.objs.length > before) this.created.push(pick); }
        }
      } else {
        const kinds = { ln: ['line'], circ: ['circ'], poly: ['poly'], vec: ['vec'], obj: ['pt', 'seg', 'line', 'ray', 'vec', 'xline', 'circ', 'poly'] }[kind];
        const o = this.pick(sx, sy, kinds);
        if (!o) { flash(); return true; }
        pick = o.id;
      }
      this.picks.push(pick);
      this.afterPick();
      return true;
    }
    afterPick() {
      const def = TOOLS[this.tool], steps = def.steps, P = this.picks.map((id) => this.by.get(id));
      // Shortcut steps: a segment given instead of two points.
      if ((this.tool === 'midpoint' || this.tool === 'perpBis' || this.tool === 'distance') && P[0] && P[0].type === 'seg' && P.length === 1) return this.complete();
      // Perpendicular / parallel / tangent need one of each kind.
      if (P.length === 2 && ['perpLine', 'parallel'].includes(this.tool)) {
        const hasPt = P.some((o) => o.type === 'pt'), hasLn = P.some((o) => isLine(o));
        if (!(hasPt && hasLn)) { this.picks.pop(); this.host.shake && this.host.shake(); this.host.changed(); return; }
      }
      if (P.length === 2 && this.tool === 'tangent') {
        const hasPt = P.some((o) => o.type === 'pt'), hasC = P.some((o) => o.type === 'circ');
        if (!(hasPt && hasC)) { this.picks.pop(); this.host.shake && this.host.shake(); this.host.changed(); return; }
      }
      if (this.picks.length < steps.length) { this.updateHint(); this.host.changed(); return; }
      if (def.ask) return this.askNumber();
      this.complete();
    }
    askNumber() {
      const def = TOOLS[this.tool], m = this.mouse || [80, 80];
      this.inlineBox = PX.inlineInput(this.host.box, m[0] + 14, m[1] + 14, def.ask.label, def.ask.def, (v) => {
        const n = parseFloat(String(v).replace('−', '-'));
        if (!isFinite(n)) { this.cancel(); this.host.changed(); return; }
        this.complete(n);
      }, () => { this.cancel(); this.host.changed(); });
    }
    downPolygon(sx, sy) {
      const s = this.snapFor(sx, sy);
      if (this.picks.length >= 3 && s.kind === 'point' && s.id === this.picks[0]) { this.finishPolygon(); return true; }
      const before = this.store.objs.length, id = this.pointFromSnap(s);
      if (this.store.objs.length > before) this.created.push(id);
      this.picks.push(id); this.updateHint(); this.host.changed();
      return true;
    }
    finishPolygon() { this.complete(); }

    /** Build the final object(s) from this.picks (and optional number n). */
    complete(n) {
      const t = this.tool, p = this.picks.slice(), O = (id) => this.by.get(id);
      const sgn = this.host.yUp ? 1 : -1, unit = this.host.unit || 1;
      let made = [];
      const add = (o) => { const r = this.add(o); made.push(r); return r; };
      switch (t) {
        case 'segment': add({ type: 'seg', a: p[0], b: p[1] }); break;
        case 'line': add({ type: 'line', a: p[0], b: p[1] }); break;
        case 'ray': add({ type: 'ray', a: p[0], b: p[1] }); break;
        case 'vector': add({ type: 'vec', a: p[0], b: p[1] }); break;
        case 'polygon': { const poly = add({ type: 'poly', pts: p }); for (let i = 0; i < p.length; i++) { /* edges are drawn by the polygon itself */ } break; }
        case 'circleC': add({ type: 'circ', c: p[0], p: p[1] }); break;
        case 'midpoint': if (O(p[0]).type === 'seg') add({ type: 'pt', def: { k: 'mid2', s: p[0] } }); else add({ type: 'pt', def: { k: 'mid', a: p[0], b: p[1] } }); break;
        case 'perpBis': if (O(p[0]).type === 'seg') add({ type: 'xline', def: { k: 'pbis', s: p[0] } }); else add({ type: 'xline', def: { k: 'pbis', a: p[0], b: p[1] } }); break;
        case 'perpLine': case 'parallel': {
          const pt = O(p[0]).type === 'pt' ? p[0] : p[1], l = pt === p[0] ? p[1] : p[0];
          add({ type: 'xline', def: { k: t === 'perpLine' ? 'perp' : 'par', p: pt, l } });
          break;
        }
        case 'angBis': add({ type: 'xline', def: { k: 'abis', a: p[0], v: p[1], b: p[2] } }); break;
        case 'tangent': {
          const pt = O(p[0]).type === 'pt' ? p[0] : p[1], c = pt === p[0] ? p[1] : p[0];
          add({ type: 'xline', def: { k: 'tang', p: pt, c, i: 0 } }); add({ type: 'xline', def: { k: 'tang', p: pt, c, i: 1 } });
          break;
        }
        case 'angle': add({ type: 'ang', a: p[0], v: p[1], b: p[2] }); break;
        case 'angleSize': {
          const nb = add({ type: 'pt', def: { k: 'tr', src: p[0], tf: { k: 'rotate', c: p[1], ang: n } } });
          nb.label = (O(p[0]).label || 'A') + "'";
          add({ type: 'ang', a: p[0], v: p[1], b: nb.id });
          break;
        }
        case 'distance': add({ type: 'dist', a: O(p[0]).type === 'seg' ? O(p[0]).a : p[0], b: O(p[0]).type === 'seg' ? O(p[0]).b : p[1] }); break;
        case 'area': add({ type: 'area', poly: p[0] }); break;
        case 'segSize': {
          const a = this.pt(p[0]), nb = add({ type: 'pt', x: a.x + n / unit, y: a.y });
          add({ type: 'seg', a: p[0], b: nb.id });
          break;
        }
        case 'circleR': add({ type: 'circ', c: p[0], r: Math.abs(n) / unit }); break;
        case 'compass': add({ type: 'circ', c: p[2], rab: [p[0], p[1]] }); break;
        case 'semicircle': add({ type: 'semi', a: p[0], b: p[1] }); break;
        case 'sector': add({ type: 'sect', c: p[0], a: p[1], b: p[2] }); break;
        case 'regular': {
          const k = Math.max(3, Math.min(24, Math.round(n))), ids = [p[0], p[1]];
          for (let j = 2; j < k; j++) ids.push(add({ type: 'pt', def: { k: 'regv', a: p[0], b: p[1], n: k, j } }).id);
          add({ type: 'poly', pts: ids });
          break;
        }
        case 'translate': this.transform(O(p[0]), { k: 'translate', v: p[1] }, add); break;
        case 'rotate': this.transform(O(p[0]), { k: 'rotate', c: p[1], ang: n }, add); break;
        case 'reflLine': this.transform(O(p[0]), { k: 'reflL', l: p[1] }, add); break;
        case 'reflPoint': this.transform(O(p[0]), { k: 'reflP', p: p[1] }, add); break;
        case 'dilate': this.transform(O(p[0]), { k: 'dil', c: p[1], f: n }, add); break;
      }
      this.created = []; this.picks = [];
      this.recompute(); this.updateHint();
      this.host.commit(); this.host.changed();
      return made;
    }

    /** Apply a transformation to any object, creating transformed copies of its defining points. */
    transform(src, tf, add) {
      const tp = (id) => {
        const o = this.by.get(id), r = add({ type: 'pt', def: { k: 'tr', src: id, tf: { ...tf } } });
        r.label = (o.label || 'P') + "'"; return r.id;
      };
      switch (src.type) {
        case 'pt': tp(src.id); break;
        case 'seg': case 'line': case 'ray': case 'vec': { const a = tp(src.a), b = tp(src.b); add({ type: src.type, a, b }); break; }
        case 'circ': {
          const c = tp(src.c);
          if (src.p != null) add({ type: 'circ', c, p: tp(src.p) });
          else add({ type: 'circ', c, r: tf.k === 'dil' ? src._g.r * Math.abs(tf.f) : src._g.r });
          break;
        }
        case 'poly': add({ type: 'poly', pts: src.pts.map(tp) }); break;
        default: break;
      }
    }

    /* ---- dragging ---- */
    dragPoint(o, sx, sy) {
      if (o.def && o.def.k === 'on') {                 // slide along its host object
        const host = this.by.get(o.def.o), r = host && this.nearestOn(host, sx, sy);
        if (r) o.def.t = r.t;
        return;
      }
      if (o.def) return;                               // dependent points are not draggable
      const ex = new Set([o.id]);
      this.store.objs.forEach((q) => { if (this.refsOf(q).includes(o.id)) ex.add(q.id); });
      const s = this.snapAt(sx, sy, ex);
      if (s.kind === 'point' || s.kind === 'on' || s.kind === 'mid' || s.kind === 'inter' || s.kind === 'free' || s.kind === 'grid' || s.kind === 'axis') { o.x = s.x; o.y = s.y; }
      this.snap = s;
    }
    freePointsOf(o, out = new Set()) {
      if (o.type === 'pt') { if (!o.def) out.add(o); return out; }
      this.refsOf(o).forEach((id) => { const q = this.by.get(id); if (q) this.freePointsOf(q, out); });
      return out;
    }
    dragObject(o, dx, dy) { this.freePointsOf(o).forEach((p) => { p.x += dx; p.y += dy; }); }

    /* ---- image placement ---- */
    pickImage() {
      const inp = PX.h('input', { type: 'file', accept: 'image/*' });
      inp.onchange = () => {
        const f = inp.files[0]; if (!f) return;
        const fr = new FileReader();
        fr.onload = () => {
          const im = new Image();
          im.onload = () => {
            const k = Math.min(1, 700 / Math.max(im.width, im.height)), cv = document.createElement('canvas');
            cv.width = Math.round(im.width * k); cv.height = Math.round(im.height * k);
            cv.getContext('2d').drawImage(im, 0, 0, cv.width, cv.height);
            const h = this.host, c = h.fromScreen(h.size()[0] / 2, h.size()[1] / 2), pp = h.ppu();
            const w = Math.min(cv.width / pp, (h.size()[0] * 0.5) / pp), hh = (w * cv.height) / cv.width;
            this.add({ type: 'img', x: c[0] - w / 2, y: h.yUp ? c[1] - hh / 2 : c[1] - hh / 2, w, h: hh, src: cv.toDataURL('image/jpeg', 0.85) });
            this.host.commit(); this.setTool('move'); this.host.toolReset && this.host.toolReset();
          };
          im.src = fr.result;
        };
        fr.readAsDataURL(f);
      };
      inp.click();
    }

    /* ======================= rendering ======================= */
    draw(ctx) {
      const h = this.host, S = (x, y) => h.toScreen(x, y);
      const objs = this.store.objs, [W, H] = h.size();
      ctx.save();
      ctx.lineJoin = 'round'; ctx.lineCap = 'round';
      // images, polygons fills, arcs
      objs.forEach((o) => { if (o.type === 'img' && o._g) this.drawImage(ctx, o); });
      objs.forEach((o) => { if (o.type === 'poly' && o._g && !o.hidden) this.drawPoly(ctx, o); });
      objs.forEach((o) => {
        if (!o._g || o.hidden) return;
        const hot = o.id === this.selId || o.id === this.hoverId;
        ctx.strokeStyle = o.color; ctx.fillStyle = o.color; ctx.lineWidth = hot ? 3.2 : 2;
        if (hot) { ctx.shadowColor = 'rgba(80,100,255,.45)'; ctx.shadowBlur = 8; }
        if (isLine(o) || o.type === 'xline') this.drawLine(ctx, o, W, H);
        else if (o.type === 'circ') { const c = S(o._g.cx, o._g.cy); ctx.beginPath(); ctx.arc(c[0], c[1], o._g.r * h.ppu(), 0, TAU); ctx.stroke(); }
        else if (o.type === 'semi' || o.type === 'sect') this.drawArc(ctx, o);
        ctx.shadowBlur = 0;
      });
      objs.forEach((o) => {
        if (!o._g || o.hidden) return;
        if (o.type === 'ang') this.drawAngle(ctx, o);
        if (o.type === 'dist') this.drawDist(ctx, o);
        if (o.type === 'area') this.drawPill(ctx, this.labelPos(o), `${nice(o._g.area)} ${h.unitName ? h.unitName + '²' : ''}`.trim(), o);
      });
      objs.forEach((o) => { if (o.type === 'pt' && o._g && !o.hidden) this.drawPoint(ctx, o); });
      this.drawPreview(ctx);
      ctx.restore();
    }
    drawImage(ctx, o) {
      if (!o._img) { o._img = new Image(); o._img.onload = () => this.host.changed(); o._img.src = o.src; }
      if (!o._img.complete) return;
      const a = this.host.toScreen(o._g.x, o._g.y), b = this.host.toScreen(o._g.x + o._g.w, o._g.y + o._g.h);
      ctx.drawImage(o._img, Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.abs(b[0] - a[0]), Math.abs(b[1] - a[1]));
      if (o.id === this.selId) { ctx.strokeStyle = '#4f5bff'; ctx.setLineDash([5, 4]); ctx.strokeRect(Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.abs(b[0] - a[0]), Math.abs(b[1] - a[1])); ctx.setLineDash([]); }
    }
    drawPoly(ctx, o) {
      const p = o._g.pts.map((q) => this.host.toScreen(q[0], q[1]));
      ctx.beginPath(); p.forEach((q, i) => (i ? ctx.lineTo(q[0], q[1]) : ctx.moveTo(q[0], q[1]))); ctx.closePath();
      ctx.fillStyle = 'rgba(0,4,85,.08)'; ctx.fill();
      const hot = o.id === this.selId || o.id === this.hoverId;
      ctx.strokeStyle = o.color; ctx.lineWidth = hot ? 3.2 : 2; ctx.stroke();
    }
    drawLine(ctx, o, W, H) {
      const g = o._g, h = this.host, a = h.toScreen(g.x1, g.y1), b = h.toScreen(g.x2, g.y2);
      let dx = b[0] - a[0], dy = b[1] - a[1]; const L = Math.hypot(dx, dy) || 1; dx /= L; dy /= L;
      const far = (W + H) * 3;
      let p1 = a, p2 = b;
      if (o.type === 'line' || o.type === 'xline') { p1 = [a[0] - dx * far, a[1] - dy * far]; p2 = [a[0] + dx * far, a[1] + dy * far]; }
      else if (o.type === 'ray') p2 = [a[0] + dx * far, a[1] + dy * far];
      ctx.beginPath(); ctx.moveTo(p1[0], p1[1]); ctx.lineTo(p2[0], p2[1]); ctx.stroke();
      if (o.type === 'vec') {
        ctx.beginPath(); ctx.moveTo(b[0], b[1]); ctx.lineTo(b[0] - dx * 12 - dy * 5, b[1] - dy * 12 + dx * 5); ctx.lineTo(b[0] - dx * 12 + dy * 5, b[1] - dy * 12 - dx * 5); ctx.closePath(); ctx.fill();
      }
    }
    drawArc(ctx, o) {
      const p = this.arcPoints(o._g).map((q) => this.host.toScreen(q[0], q[1]));
      ctx.beginPath(); p.forEach((q, i) => (i ? ctx.lineTo(q[0], q[1]) : ctx.moveTo(q[0], q[1])));
      if (o._g.sector) { const c = this.host.toScreen(o._g.cx, o._g.cy); ctx.lineTo(c[0], c[1]); ctx.closePath(); ctx.fillStyle = 'rgba(0,4,85,.08)'; ctx.fill(); }
      ctx.stroke();
    }
    drawAngle(ctx, o) {
      const g = o._g, h = this.host, v = h.toScreen(g.vx, g.vy), R = 26;
      // a0..a1 are visual counter-clockwise angles; on screen (y down) that is (cos a, -sin a).
      ctx.beginPath(); ctx.moveTo(v[0], v[1]);
      for (let i = 0; i <= 30; i++) { const a = g.a0 + ((g.a1 - g.a0) * i) / 30; ctx.lineTo(v[0] + R * Math.cos(a), v[1] - R * Math.sin(a)); }
      ctx.closePath(); ctx.fillStyle = 'rgba(79,91,255,.14)'; ctx.fill();
      ctx.strokeStyle = o.color; ctx.lineWidth = 1.5; ctx.stroke();
      this.drawPill(ctx, this.labelPos(o), nice(g.deg) + '°', o);
    }
    drawDist(ctx, o) {
      const g = o._g, h = this.host, a = h.toScreen(g.x1, g.y1), b = h.toScreen(g.x2, g.y2);
      ctx.save(); ctx.setLineDash([2, 4]); ctx.strokeStyle = '#7f86c9'; ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke(); ctx.restore();
      this.drawPill(ctx, this.labelPos(o), `${nice(g.len)}${h.unitName ? ' ' + h.unitName : ''}`, o);
    }
    drawPill(ctx, pos, text, o) {
      if (!pos) return;
      const p = this.host.toScreen(pos.x, pos.y);
      ctx.save(); ctx.font = '600 12px Quicksand, sans-serif';
      const w = ctx.measureText(text).width + 12;
      ctx.fillStyle = 'rgba(255,255,255,.92)'; ctx.strokeStyle = (o.id === this.selId) ? '#4f5bff' : 'rgba(0,4,85,.25)'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.roundRect(p[0] - w / 2, p[1] - 10, w, 20, 6); ctx.fill(); ctx.stroke();
      ctx.fillStyle = NAVY; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(text, p[0], p[1] + 0.5);
      ctx.restore();
    }
    drawPoint(ctx, o) {
      const p = this.host.toScreen(o._g.x, o._g.y), free = !o.def, hot = o.id === this.selId || o.id === this.hoverId;
      ctx.save();
      if (hot) { ctx.fillStyle = 'rgba(79,91,255,.22)'; ctx.beginPath(); ctx.arc(p[0], p[1], 11, 0, TAU); ctx.fill(); }
      ctx.fillStyle = free ? o.color : '#6a70ad';
      ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.arc(p[0], p[1], hot ? 5.6 : 4.6, 0, TAU); ctx.fill(); ctx.stroke();
      if (o.label) { ctx.font = '700 13px Quicksand, sans-serif'; ctx.fillStyle = NAVY; ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(255,255,255,.85)'; ctx.strokeText(o.label, p[0] + 8, p[1] - 8); ctx.fillText(o.label, p[0] + 8, p[1] - 8); }
      ctx.restore();
    }

    /** Live construction preview + magnetic-snap indicator. */
    drawPreview(ctx) {
      const t = this.tool, def = TOOLS[t], h = this.host;
      if (!this.mouse || !def || t === 'move') return;
      const s = this.snap || this.snapFor(this.mouse[0], this.mouse[1]);
      const S = (x, y) => h.toScreen(x, y), m = S(s.x, s.y);
      const P = this.picks.map((id) => this.pt(id)).filter(Boolean).map((g) => S(g.x, g.y));
      ctx.save();
      ctx.strokeStyle = 'rgba(79,91,255,.85)'; ctx.fillStyle = 'rgba(79,91,255,.85)'; ctx.lineWidth = 1.8; ctx.setLineDash([6, 5]);
      const seg = (a, b) => { ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke(); };
      const [W, H] = h.size(), far = (W + H) * 2;
      const extend = (a, b, back) => { let dx = b[0] - a[0], dy = b[1] - a[1]; const L = Math.hypot(dx, dy) || 1; dx /= L; dy /= L; seg(back ? [a[0] - dx * far, a[1] - dy * far] : a, [a[0] + dx * far, a[1] + dy * far]); };
      if (P.length) {
        const a = P[0];
        if (t === 'segment' || t === 'vector' || t === 'distance' || t === 'midpoint' || t === 'perpBis' || t === 'segSize' || t === 'semicircle') seg(a, m);
        else if (t === 'line') extend(a, m, true);
        else if (t === 'ray') extend(a, m, false);
        else if (t === 'circleC' || t === 'sector') { ctx.beginPath(); ctx.arc(a[0], a[1], Math.hypot(m[0] - a[0], m[1] - a[1]), 0, TAU); ctx.stroke(); seg(a, m); }
        else if (t === 'polygon') { ctx.beginPath(); P.forEach((q, i) => (i ? ctx.lineTo(q[0], q[1]) : ctx.moveTo(q[0], q[1]))); ctx.lineTo(m[0], m[1]); ctx.stroke(); }
        else if (t === 'regular') seg(a, m);
        else if (t === 'angle' || t === 'angBis' || t === 'angleSize') { P.forEach((q, i) => i && seg(P[i - 1], q)); seg(P[P.length - 1], m); }
        else if (t === 'compass' && P.length === 2) { ctx.beginPath(); ctx.arc(m[0], m[1], Math.hypot(P[1][0] - P[0][0], P[1][1] - P[0][1]), 0, TAU); ctx.stroke(); }
        else if (t === 'compass') seg(a, m);
      }
      ctx.setLineDash([]);
      // snap marker + caption
      ctx.lineWidth = 2; ctx.strokeStyle = s.kind === 'free' ? 'rgba(79,91,255,.6)' : '#ff4d8d';
      ctx.beginPath(); ctx.arc(m[0], m[1], s.kind === 'free' ? 4 : 8, 0, TAU); ctx.stroke();
      if (s.label) {
        ctx.font = '600 11px Quicksand, sans-serif';
        const w = ctx.measureText(s.label).width + 12;
        ctx.fillStyle = 'rgba(0,4,85,.88)'; ctx.beginPath(); ctx.roundRect(m[0] + 12, m[1] + 10, w, 20, 6); ctx.fill();
        ctx.fillStyle = '#fff'; ctx.textBaseline = 'middle'; ctx.fillText(s.label, m[0] + 18, m[1] + 20.5);
      }
      ctx.restore();
    }

    /* ======================= algebra linking (graph) ======================= */
    /** Human-readable definitions, shown live in the Graph Calculator's algebra panel. */
    describe() {
      const f = (n) => nice(n), rows = [];
      this.store.objs.forEach((o) => {
        const g = o._g; if (!g || o.hidden) return;
        let text = null;
        const line = (g1) => {
          const dx = g1.x2 - g1.x1, dy = g1.y2 - g1.y1;
          if (Math.abs(dx) < 1e-9) return `x = ${f(g1.x1)}`;
          const m = dy / dx, b = g1.y1 - m * g1.x1;
          const ms = Math.abs(m - 1) < 1e-9 ? '' : Math.abs(m + 1) < 1e-9 ? '−' : f(m);
          return `y = ${ms}${Math.abs(m) < 1e-9 ? '' : 'x'}${Math.abs(b) < 1e-9 ? (Math.abs(m) < 1e-9 ? '0' : '') : (Math.abs(m) < 1e-9 ? '' : b < 0 ? ' − ' : ' + ') + f(Math.abs(Math.abs(m) < 1e-9 ? b : b))}`;
        };
        switch (o.type) {
          case 'pt': text = `${o.label} = (${f(g.x)}, ${f(g.y)})`; break;
          case 'seg': text = `Segment ${this.lab(o.a)}${this.lab(o.b)} = ${f(dist(g.x1, g.y1, g.x2, g.y2))}`; break;
          case 'vec': text = `Vector ${this.lab(o.a)}${this.lab(o.b)} = (${f(g.x2 - g.x1)}, ${f(g.y2 - g.y1)})`; break;
          case 'line': case 'xline': case 'ray': text = line(g) + (o.type === 'ray' ? '  (ray)' : ''); break;
          case 'circ': text = `(x ${g.cx < 0 ? '+' : '−'} ${f(Math.abs(g.cx))})² + (y ${g.cy < 0 ? '+' : '−'} ${f(Math.abs(g.cy))})² = ${f(g.r * g.r)}`; break;
          case 'poly': text = `Polygon ${o.pts.map((i) => this.lab(i)).join('')}`; break;
          case 'ang': text = `∠ ${this.lab(o.a)}${this.lab(o.v)}${this.lab(o.b)} = ${f(g.deg)}°`; break;
          case 'dist': text = `d(${this.lab(o.a)}, ${this.lab(o.b)}) = ${f(g.len)}`; break;
          case 'area': text = `Area = ${f(g.area)}`; break;
          default: break;
        }
        if (text) rows.push({ id: o.id, text, free: o.type === 'pt' && !o.def, color: o.color });
      });
      return rows;
    }
    lab(id) { const o = this.by.get(id); return o && o.label ? o.label : '?'; }
    /** Edit a free point from the algebra panel: "A = (2, 3)". */
    setPointFromText(id, text) {
      const o = this.by.get(id), m = /\(\s*([-−0-9.eE+]+)\s*,\s*([-−0-9.eE+]+)\s*\)/.exec(text);
      if (!o || o.def || !m) return false;
      const x = parseFloat(m[1].replace('−', '-')), y = parseFloat(m[2].replace('−', '-'));
      if (!isFinite(x) || !isFinite(y)) return false;
      o.x = x; o.y = y; this.recompute(); return true;
    }
  };

  /* ---------- tool list UI shared by the whiteboard popover and the graph "Tools" tab ---------- */
  PX.Geo.buildToolList = function (container, geo, onPick) {
    container.innerHTML = '';
    const buttons = [];
    SECTIONS.forEach(([title, items]) => {
      container.append(PX.h('h4', { class: 'tl-title' }, title));
      const grid = PX.h('div', { class: 'tl-grid' });
      items.forEach(([id, label]) => {
        const b = PX.h('button', { class: 'tl-item', 'data-tool': id, type: 'button', onclick: () => { geo.setTool(id); sync(); onPick && onPick(id); } },
          PX.h('span', { class: 'tl-ic', html: PX.icon(id, 36, 'geo') }), PX.h('span', { class: 'tl-lab', html: label }));
        buttons.push(b); grid.append(b);
      });
      container.append(grid);
    });
    const sync = () => buttons.forEach((b) => b.classList.toggle('active', b.dataset.tool === geo.tool));
    sync();
    container.sync = sync;
    return sync;
  };
  PX.Geo.TOOLS = TOOLS;
})();
