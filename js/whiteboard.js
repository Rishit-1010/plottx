/* ==========================================================================
   PLOTTX · whiteboard.js
   Smart whiteboard workspace: canvas, floating toolbar with the two-click popover
   pattern, pen / eraser / select / geometry / text / more, boards and history.
   Drawing primitives live in wb-draw.js, dynamic geometry in geo.js.
   ========================================================================== */
(function () {
  'use strict';
  const PX = (window.PX = window.PX || {});
  const D = PX.draw;
  const { h, $, $$, clamp } = PX;
  const WB = (PX.wb = {});
  const CM = D.CM;

  /* ---------- palettes (from Desktop - 5 / 8 / 9) ---------- */
  const PEN_SWATCHES = ['#000000', '#000455', '#ff0000', '#ffa500', '#ffff00', '#119911', '#808080', '#ffffff', '#a8ff00', 'custom'];
  const SHAPE_SWATCHES = ['#000000', '#000455', '#ff0000', '#ffa500', '#ffff00', '#119911', '#ff00c8', '#ffffff', 'custom'];
  const FONTS = ['Quicksand', 'Arial', 'Georgia', 'Times New Roman', 'Courier New', 'Verdana', 'Trebuchet MS', 'Comic Sans MS'];
  const HAS_POP = new Set(['select', 'pen', 'eraser', 'geometry', 'text']);
  const TOOL_LIST = [['select', 'Select'], ['move', 'Move'], ['pen', 'Pen'], ['eraser', 'Eraser'], ['geometry', 'Geometry'], ['clear', 'Clear'], ['text', 'Text'], ['more', 'More'], ['undo', 'Undo'], ['redo', 'Redo'], ['board', 'Board'], ['add', 'Add'], ['delete', 'Delete']];

  /* ---------- state ---------- */
  const S = {
    tool: 'pen',
    pen: { color: '#000455', size: 4 },
    eraser: { mode: 'erase', size: 24 },
    select: { mode: 'lasso' },
    geo: { tab: 'shapes', color: '#000000', shape: 'line' },
    text: { font: 'Quicksand', size: 10, color: '#000000', b: false, i: false, u: false, s: false, sh: false, align: 'left' },
    smart: { ink: true, smooth: true, grid: false, guides: true },
    boards: [], cur: 0,
  };
  WB.state = S;
  const newBoard = () => ({ id: PX.uid(), items: [], geo: { objs: [], seq: 0, lab: 0, plab: 0 }, view: { x: 0, y: 0, k: 1 }, bg: { color: '#ffffff', pattern: 'none', image: null }, hist: [], hi: -1 });
  const B = () => S.boards[S.cur];

  let root, cv, ctx, layer, tbEl, pop, dlg, hint, W = 0, H = 0, dpr = 1, geo;
  let ov = null;                               // export override { view, W, H }
  let cur = null;                              // active pointer gesture
  const pointers = new Map();
  let sel = { ids: new Set(), pts: new Set() };// current selection
  let selBar = null, textEd = null, popTool = null;

  const V = () => (ov ? ov.view : B().view);
  const SZ = () => (ov ? [ov.W, ov.H] : [W, H]);
  const s2w = (sx, sy) => [sx / V().k + V().x, sy / V().k + V().y];
  const w2s = (x, y) => [(x - V().x) * V().k, (y - V().y) * V().k];
  const redraw = PX.raf(() => draw());
  WB.redraw = redraw;

  /* ======================= history ======================= */
  function snap() { return JSON.stringify({ items: B().items, geo: B().geo }, (k, v) => (k[0] === '_' ? undefined : v)); }
  function commit() {
    const b = B();
    b.hist = b.hist.slice(0, b.hi + 1); b.hist.push(snap());
    if (b.hist.length > 80) b.hist.shift();
    b.hi = b.hist.length - 1;
    PX.app && PX.app.changed();
    updateUndoState();
  }
  function restore(i) {
    const b = B(), d = JSON.parse(b.hist[i]);
    b.hi = i; b.items = d.items; b.geo = d.geo; geo.load(b.geo);
    clearSel(); updateUndoState(); redraw(); PX.app && PX.app.changed();
  }
  function undo() { if (B().hi > 0) restore(B().hi - 1); }
  function redo() { if (B().hi < B().hist.length - 1) restore(B().hi + 1); }
  function updateUndoState() {
    const b = B();
    $('[data-tool="undo"]', tbEl).classList.toggle('dim', b.hi <= 0);
    $('[data-tool="redo"]', tbEl).classList.toggle('dim', b.hi >= b.hist.length - 1);
  }

  /* ======================= boards ======================= */
  function loadBoard(i) {
    finishText(); clearSel(); geo.cancel();
    S.cur = clamp(i, 0, S.boards.length - 1);
    geo.load(B().geo);
    if (!B().hist.length) commit();
    $('.tb-count', tbEl).textContent = `${S.cur + 1}/${S.boards.length}`;
    updateUndoState(); redraw();
  }
  function addBoard() { const b = newBoard(); S.boards.splice(S.cur + 1, 0, b); loadBoard(S.cur + 1); commit(); }
  function deleteBoard() {
    const removed = S.boards[S.cur], idx = S.cur;
    if (S.boards.length === 1) { B().items = []; geo.clearAll(); B().geo = geo.store; commit(); redraw(); return; }
    S.boards.splice(S.cur, 1);
    loadBoard(Math.min(idx, S.boards.length - 1));
    PX.toast('Board deleted', { label: 'Undo', fn: () => { S.boards.splice(idx, 0, removed); loadBoard(idx); } });
  }
  function clearBoard() {                                        // no confirmation: fully undoable
    clearSel(); finishText();
    B().items = []; geo.clearAll(); B().geo = geo.store; commit(); redraw();
  }

  /* ======================= init / layout ======================= */
  WB.init = function () {
    root = $('#ws-whiteboard'); cv = $('#wb-canvas'); layer = $('#wb-layer'); tbEl = $('#toolbar'); pop = $('#popover'); dlg = $('#dialog'); hint = $('#geo-hint');
    ctx = cv.getContext('2d');
    S.boards = [newBoard()];

    geo = WB.geo = new PX.Geo({
      yUp: false, unit: 1 / CM, unitName: 'cm', geoColor: '#000455', box: layer,
      toScreen: w2s, fromScreen: s2w, ppu: () => V().k, size: SZ,
      changed: redraw, commit, shake: () => { root.classList.remove('shake'); void root.offsetWidth; root.classList.add('shake'); },
      toolReset: () => { syncGeoList(); },
    });
    geo.hintEl = hint;
    geo.load(B().geo);

    buildToolbar();
    new ResizeObserver(resize).observe(root);
    bindCanvas();
    bindKeys();
    document.addEventListener('pointerdown', (e) => {                       // close popover when clicking outside it
      if (pop.classList.contains('open') && !pop.contains(e.target) && !tbEl.contains(e.target) && !e.target.closest('.cp-pop')) closePopover();
    }, true);
    commit();
    setTool('pen', true);
    resize();
  };
  function resize() {
    const r = root.getBoundingClientRect();
    if (!r.width) return;
    dpr = window.devicePixelRatio || 1; W = r.width; H = r.height;
    cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
    cv.style.width = W + 'px'; cv.style.height = H + 'px';
    redraw();
  }
  WB.resize = resize;

  /* ======================= toolbar ======================= */
  /* Item centres (px from the toolbar's left edge) measured from the design frames.
     The bar is 760 wide and each item is positioned by its centre, so nothing drifts. */
  // tight 52px pitch (was ~62px); the board switcher (100 wide) and Add/Delete follow
  const TB_X = { select: 32, move: 84, pen: 136, eraser: 188, geometry: 240, clear: 292, text: 344, more: 396, undo: 448, redo: 500, board: 592, add: 673, delete: 725 };
  function buildToolbar() {
    tbEl.innerHTML = '';
    const track = h('div', { class: 'tb-track' });
    TOOL_LIST.forEach(([id, label]) => {
      const x = TB_X[id] + 'px';
      if (id === 'board') {
        track.append(h('div', { class: 'tb-item tb-board', 'data-tool': 'board', style: { left: x } },
          h('button', { class: 'tb-nav l', 'aria-label': 'Previous board', html: PX.icon('chevL', 40), onclick: () => loadBoard(S.cur - 1) }),
          h('span', { class: 'tb-count' }, '1/1'),
          h('button', { class: 'tb-nav r', 'aria-label': 'Next board', html: PX.icon('chevR', 40), onclick: () => loadBoard(S.cur + 1) }),
          h('span', { class: 'tb-lab' }, label)));
        return;
      }
      track.append(h('button', { class: 'tb-item', 'data-tool': id, type: 'button', title: label, style: { left: x }, onclick: () => clickTool(id) },
        h('span', { class: 'tb-ic', html: PX.icon(id === 'add' ? 'plus' : id === 'delete' ? 'trash' : id, 40) }),
        h('span', { class: 'tb-lab' }, label)));
    });
    tbEl.append(track);
  }
  /** One click selects; a second click on the active tool opens its popover. */
  function clickTool(id) {
    switch (id) {
      case 'undo': return undo();
      case 'redo': return redo();
      case 'clear': return clearBoard();
      case 'add': return addBoard();
      case 'delete': return deleteBoard();
      case 'more': return openMore();
    }
    if (S.tool === id) { if (HAS_POP.has(id)) (pop.classList.contains('open') && popTool === id ? closePopover() : openPopover(id)); return; }
    setTool(id);
  }
  function setTool(id, silent) {
    finishText();
    if (S.tool === 'geometry' && id !== 'geometry') geo.setTool('move');
    S.tool = id;
    closePopover();
    $$('.tb-item[data-tool]', tbEl).forEach((b) => b.classList.toggle('active', b.dataset.tool === id));
    cv.dataset.tool = id;
    if (id !== 'select') { /* keep selection only for select tool */ if (!silent) clearSel(); }
    if (id === 'geometry') geo.setTool(S.geo.tab === 'tools' ? geo.tool : 'move');
    else hint.classList.remove('show');
    redraw();
  }
  WB.setTool = setTool;
  WB.insertImage = (c) => insertImage(c);

  /* ======================= popovers ======================= */
  function closePopover() { pop.classList.remove('open'); popTool = null; if (hint && S.tool !== 'geometry') hint.classList.remove('show'); }
  function openPopover(tool) {
    popTool = tool;
    pop.className = 'pop glass open pop-' + tool;
    pop.innerHTML = ''; pop.style.width = ''; pop.style.height = '';
    const build = { pen: popPen, eraser: popEraser, select: popSelect, text: popText, geometry: popGeometry }[tool];
    build();
    placePopover(tool);
  }
  /** Centre the popover on its tool button, 11px above the toolbar, with the notch under the tool. */
  function placePopover(tool) {
    const btn = $(`.tb-item[data-tool="${tool}"]`, tbEl), rr = root.getBoundingClientRect(), br = btn.getBoundingClientRect(), tr = tbEl.getBoundingClientRect();
    const pw = pop.offsetWidth, cx = br.left + br.width / 2 - rr.left;
    const left = clamp(cx - pw / 2, 8, rr.width - pw - 8);
    pop.style.left = left + 'px';
    pop.style.bottom = rr.bottom - tr.top + 11 + 'px';
    pop.style.setProperty('--arrow', clamp(cx - left, 18, pw - 18) + 'px');
    const room = tr.top - rr.top - 24;
    if (pop.offsetHeight > room) pop.style.height = room + 'px';
  }
  /** place a child at an exact spot inside a popover: l/t = top-left, or cx/cy = centre (design px) */
  const at = (el, o) => {
    const st = el.style; st.position = 'absolute';
    if (o.w != null) st.width = o.w + 'px'; if (o.h != null) st.height = o.h + 'px';
    st.left = (o.cx != null ? o.cx - (o.w || 0) / 2 : o.l) + 'px';
    st.top = (o.cy != null ? o.cy - (o.h || 0) / 2 : o.t) + 'px';
    return el;
  };
  const lab = (text, o, cls) => at(h('div', { class: 'pl ' + (cls || '') }, text), o);
  const closeBtn = (cx, cy) => at(h('button', { class: 'pop-x', 'aria-label': 'Close', html: PX.icon('close', 40), onclick: closePopover }), { cx: cx || 180, cy: cy || 20, w: 18, h: 18 });
  /** colour swatches: ø20 dots, white tick on the active one, rainbow button opens the HSV picker */
  function swatches(list, get, set, cols, o) {
    const wrap = h('div', { class: 'swatches' + (o ? '' : ' flow'), style: { gridTemplateColumns: `repeat(${cols || 9}, 20px)` } });
    if (o) at(wrap, o);
    const paint = () => {
      wrap.innerHTML = '';
      list.forEach((c) => {
        const isCustom = c === 'custom', active = isCustom ? !list.includes(get()) : get() === c;
        const light = c === '#ffffff' || c === '#ffff00' || c === '#a8ff00';
        const b = h('button', { class: 'sw' + (isCustom ? ' sw-rainbow' : '') + (c === '#ffffff' ? ' white' : '') + (active ? ' on' : ''), type: 'button', 'aria-label': isCustom ? 'Custom colour' : c, style: isCustom ? {} : { background: c } },
          active ? h('span', { class: light ? 'tick dark' : 'tick', html: PX.icon('check', 12) }) : null);
        b.addEventListener('click', () => {
          if (isCustom) PX.colorPicker.open(b, get(), (v) => { set(v); paint(); });
          else { set(c); paint(); }
        });
        wrap.append(b);
      });
    };
    paint();
    return wrap;
  }
  /** navy-filled range slider (thumb is a white dot) */
  function slider(min, max, val, on, o, cls) {
    const el = at(h('input', { type: 'range', min, max, value: val, class: 'rng ' + (cls || '') }), o);
    const fill = () => el.style.setProperty('--p', ((el.value - min) / (max - min)) * 100 + '%');
    el.addEventListener('input', () => { fill(); on(+el.value); });
    fill();
    return el;
  }
  const sizeOf = (w, h_) => { pop.style.width = w + 'px'; pop.style.height = h_ ? h_ + 'px' : ''; };

  /* Pen 200 x 170 */
  function popPen() {
    sizeOf(200, 170);
    pop.append(lab('COLOUR', { l: 21, t: 22 }), closeBtn(180, 20),
      swatches(PEN_SWATCHES, () => S.pen.color, (c) => { S.pen.color = c; }, 5, { l: 25, t: 47 }),
      lab('SIZE', { l: 21, t: 114 }),
      slider(1, 28, S.pen.size, (v) => { S.pen.size = v; }, { l: 25, t: 137, w: 140, h: 20 }));
  }
  /* Eraser 163 x 151 */
  function popEraser() {
    sizeOf(163, 151);
    const mk = (id, text, icon, top) => at(h('button', { class: 'ebtn' + (S.eraser.mode === id ? ' on' : ''), type: 'button', 'data-m': id,
      onclick: () => { S.eraser.mode = id; $$('.ebtn', pop).forEach((b) => b.classList.toggle('on', b.dataset.m === id)); redraw(); } },
      h('span', { html: PX.icon(icon, 18) }), text), { l: 20, t: top, w: 124, h: 30 });
    pop.append(lab('ERASER', { l: 20, t: 17 }, 'sm'), closeBtn(144, 20),
      mk('erase', 'Eraser', 'eraserMini', 42),
      lab('SIZE', { l: 28, t: 76 }, 'xs'),
      slider(6, 80, S.eraser.size, (v) => { S.eraser.size = v; redraw(); }, { l: 28, t: 82, w: 108, h: 16 }, 'small'),
      mk('select', 'Select & Erase', 'lasso', 108));
  }
  /* Select 200 wide (no frame in the design; follows the Pen popover's styling) */
  function popSelect() {
    sizeOf(200, 150);
    const mk = (id, text, icon, top) => at(h('button', { class: 'ebtn' + (S.select.mode === id ? ' on' : ''), type: 'button', 'data-m': id,
      onclick: () => { S.select.mode = id; $$('.ebtn', pop).forEach((b) => b.classList.toggle('on', b.dataset.m === id)); } },
      h('span', { html: PX.icon(icon, 18) }), text), { l: 25, t: top, w: 150, h: 30 });
    pop.append(lab('SELECT', { l: 21, t: 22 }), closeBtn(180, 20), mk('lasso', 'Lasso', 'lasso', 47), mk('rect', 'Marquee', 'marquee', 87),
      lab('Drag to select, then move or delete.', { l: 21, t: 124 }, 'xs note'));
  }
  /* Text 300 x 299 */
  function popText() {
    sizeOf(300, 299);
    const T = S.text;
    const font = at(h('select', { class: 'sel', 'aria-label': 'Font' }, FONTS.map((f) => h('option', { value: f, selected: f === T.font }, f))), { l: 25, t: 67, w: 160, h: 30 });
    font.onchange = () => { T.font = font.value; applyTextStyle(); };
    const size = at(h('input', { type: 'number', min: 4, max: 120, value: T.size, class: 'num', 'aria-label': 'Size' }), { l: 220, t: 67, w: 40, h: 30 });
    size.oninput = () => { T.size = clamp(+size.value || 10, 4, 120); applyTextStyle(); };
    const spin = (d, top, icon) => at(h('button', { class: 'spin', 'aria-label': d > 0 ? 'Increase size' : 'Decrease size', html: PX.icon(icon, 8), onclick: () => { size.value = clamp((+size.value || 10) + d, 4, 120); size.oninput(); } }), { l: 247, t: top, w: 12, h: 10 });
    const tog = (k, icon, label, cx) => { const b = at(h('button', { class: 'tg' + (T[k] ? ' on' : ''), type: 'button', title: label, html: PX.icon(icon, 40), onclick: () => { T[k] = !T[k]; b.classList.toggle('on', T[k]); applyTextStyle(); } }), { cx, cy: 202, w: 40, h: 28 }); return b; };
    const al = (k, icon, cx) => at(h('button', { class: 'tg al' + (T.align === k ? ' on' : ''), type: 'button', 'data-a': k, title: 'Align ' + k, html: PX.icon(icon, 12),
      onclick: () => { T.align = k; $$('.al', pop).forEach((x) => x.classList.toggle('on', x.dataset.a === k)); applyTextStyle(); } }), { cx, cy: 267, w: 50, h: 28 });
    pop.append(lab('TEXT', { l: 16, t: 17 }, 'ttl'), closeBtn(280, 20),
      lab('Font', { l: 25, t: 41 }, 'md'), font, lab('Size:', { l: 188, t: 74 }, 'sm2'), size, spin(1, 72, 'spinUp'), spin(-1, 82, 'spinDown'),
      lab('Colour', { l: 25, t: 106 }, 'md'), swatches(SHAPE_SWATCHES, () => T.color, (c) => { T.color = c; applyTextStyle(); }, 9, { l: 25, t: 132 }),
      lab('Styling', { l: 25, t: 161 }, 'md'),
      tog('b', 'bold', 'Bold', 45), tog('i', 'italic', 'Italic', 95), tog('u', 'underline', 'Underline', 145), tog('s', 'strike', 'Strikethrough', 195), tog('sh', 'shadow', 'Shadow', 245),
      lab('Alignment', { l: 25, t: 226 }, 'md'),
      al('left', 'alignL', 50), al('center', 'alignC', 110), al('right', 'alignR', 170), al('justify', 'alignJ', 230));
  }
  /* Geometry 300 wide: grey header band (70) with title + tabs, white body */
  function popGeometry() {
    const G = S.geo;
    pop.style.width = '300px';
    pop.style.height = G.tab === 'tools' ? '520px' : '299px';
    const head = h('div', { class: 'gh' }, lab('GEOMETRY', { l: 16, t: 17 }, 'ttl'), closeBtn(280, 20),
      h('div', { class: 'gtabs' }, ['shapes', 'tools', 'instruments'].map((t) => h('button', { class: 'gtab' + (G.tab === t ? ' on' : ''), type: 'button',
        onclick: () => { G.tab = t; geo.setTool(t === 'tools' ? geo.tool : 'move'); openPopover('geometry'); } }, t[0].toUpperCase() + t.slice(1)))));
    const body = h('div', { class: 'gbody' });
    pop.append(head, body);
    if (G.tab === 'shapes') {
      body.append(lab('COLOUR', { l: 17, t: 12 }, 'sm'), swatches(SHAPE_SWATCHES, () => G.color, (c) => { G.color = c; }, 9, { l: 20, t: 36 }), lab('SHAPE', { l: 17, t: 68 }, 'sm'));
      const grid = at(h('div', { class: 'shape-grid' }), { l: 15, t: 93 });
      D.SHAPES.forEach((k) => grid.append(h('button', { class: 'shp' + (G.shape === k ? ' on' : ''), type: 'button', title: D.SHAPE_NAMES[k], 'data-k': k, html: D.shapeIcon(k),
        onclick: () => { G.shape = k; $$('.shp', grid).forEach((b) => b.classList.toggle('on', b.dataset.k === k)); } })));
      for (let i = D.SHAPES.length; i < 21; i++) grid.append(h('span', { class: 'shp empty' }));
      body.append(grid);
    } else if (G.tab === 'tools') {
      body.classList.add('scroll');
      const list = h('div', { class: 'tl' });
      body.append(list);
      PX.Geo.buildToolList(list, geo, () => { G.tab = 'tools'; });
      WB._toolList = list;
    } else {
      body.append(h('div', { class: 'inst-row' }, [['ruler', 'Ruler'], ['compass', 'Compass'], ['protractor', 'Protractor']].map(([id, label]) =>
        h('button', { class: 'inst', type: 'button', onclick: () => addInstrument(id) }, h('span', { html: PX.icon(id, 34) }), h('span', null, label)))));
    }
  }
  function syncGeoList() { if (WB._toolList && WB._toolList.sync) WB._toolList.sync(); }

  function addInstrument(kind) {
    const k = V().k, c = s2w(W / 2, H / 2);
    const it = kind === 'ruler' ? { t: 'ruler', x: c[0] - D.RULER.len / 2, y: c[1], a: 0 }
      : kind === 'protractor' ? { t: 'protractor', x: c[0], y: c[1] + 60 / k, a: 0 }
        : { t: 'compass', x: c[0] - 60 / k, y: c[1], r: 130, a: -0.15 };
    it.id = PX.uid(); B().items.push(it); commit(); redraw();
    PX.toast(kind[0].toUpperCase() + kind.slice(1) + ' added');
  }

  /* ======================= selection helpers ======================= */
  function clearSel() { sel = { ids: new Set(), pts: new Set() }; if (selBar) { selBar.remove(); selBar = null; } }
  const hasSel = () => sel.ids.size || sel.pts.size;
  function selBox() {
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9, any = false;
    B().items.forEach((it) => { if (sel.ids.has(it.id)) { const b = D.bbox(it); x0 = Math.min(x0, b.x); y0 = Math.min(y0, b.y); x1 = Math.max(x1, b.x + b.w); y1 = Math.max(y1, b.y + b.h); any = true; } });
    sel.pts.forEach((id) => { const o = geo.get(id); if (o && o._g) { x0 = Math.min(x0, o._g.x - 6); y0 = Math.min(y0, o._g.y - 6); x1 = Math.max(x1, o._g.x + 6); y1 = Math.max(y1, o._g.y + 6); any = true; } });
    return any ? { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } : null;
  }
  function polyHas(poly, x, y) {
    let c = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      if ((poly[i][1] > y) !== (poly[j][1] > y) && x < ((poly[j][0] - poly[i][0]) * (y - poly[i][1])) / (poly[j][1] - poly[i][1]) + poly[i][0]) c = !c;
    }
    return c;
  }
  /** items & geometry points touched by a lasso polygon or marquee rectangle (world coords) */
  function regionHits(region) {
    const out = { ids: new Set(), pts: new Set(), imgs: new Set() };
    const rect = region.mode === 'rect';
    let x0, y0, x1, y1;
    if (rect) { const p = region.pts; x0 = Math.min(p[0][0], p[1][0]); x1 = Math.max(p[0][0], p[1][0]); y0 = Math.min(p[0][1], p[1][1]); y1 = Math.max(p[0][1], p[1][1]); }
    const inside = (x, y) => (rect ? x >= x0 && x <= x1 && y >= y0 && y <= y1 : polyHas(region.pts, x, y));
    B().items.forEach((it) => {
      const bb = D.bbox(it);
      if (rect) { if (bb.x <= x1 && bb.x + bb.w >= x0 && bb.y <= y1 && bb.y + bb.h >= y0) out.ids.add(it.id); return; }
      const samples = [];
      if (it.t === 'pen') for (let i = 0; i < it.pts.length; i += 2) samples.push([it.pts[i], it.pts[i + 1]]);
      else samples.push([bb.x, bb.y], [bb.x + bb.w, bb.y], [bb.x, bb.y + bb.h], [bb.x + bb.w, bb.y + bb.h], [bb.x + bb.w / 2, bb.y + bb.h / 2], [bb.x + bb.w / 2, bb.y], [bb.x + bb.w / 2, bb.y + bb.h], [bb.x, bb.y + bb.h / 2], [bb.x + bb.w, bb.y + bb.h / 2]);
      if (samples.some((s) => inside(s[0], s[1]))) out.ids.add(it.id);
    });
    geo.store.objs.forEach((o) => {
      if (o.type === 'pt' && o._g && inside(o._g.x, o._g.y)) out.pts.add(o.id);
      if (o.type === 'img' && o._g && inside(o._g.x + o._g.w / 2, o._g.y + o._g.h / 2)) out.imgs.add(o.id);
    });
    return out;
  }
  function showSelBar() {
    if (selBar) { selBar.remove(); selBar = null; }
    const bb = selBox(); if (!bb) return;
    selBar = h('div', { class: 'selbar glass' },
      h('button', { title: 'Duplicate', html: PX.icon('duplicate', 18), onclick: duplicateSel }),
      h('button', { title: 'Delete', html: PX.icon('trash', 40), onclick: deleteSel }));
    layer.append(selBar); placeSelBar();
  }
  function placeSelBar() {
    if (!selBar) return;
    const bb = selBox(); if (!bb) return;
    const p = w2s(bb.x + bb.w, bb.y), q = w2s(bb.x, bb.y + bb.h);
    selBar.style.left = clamp(p[0] - 70, 8, W - 90) + 'px';
    selBar.style.top = clamp(p[1] - 48, 8, H - 120) + 'px';
  }
  function duplicateSel() {
    if (!sel.ids.size) { PX.toast('Duplicate works on drawings, shapes and text'); return; }
    const off = 24 / V().k, clones = [];
    B().items.forEach((it) => { if (sel.ids.has(it.id)) { const c = JSON.parse(JSON.stringify(it, (k, v) => (k[0] === '_' ? undefined : v))); c.id = PX.uid(); D.translate(c, off, off); clones.push(c); } });
    B().items.push(...clones);
    sel = { ids: new Set(clones.map((c) => c.id)), pts: new Set() };
    commit(); showSelBar(); redraw();
  }
  function deleteSel() {
    if (!hasSel()) return false;
    B().items = B().items.filter((it) => !sel.ids.has(it.id));
    sel.pts.forEach((id) => geo.get(id) && geo.remove(id));
    B().geo = geo.store;
    clearSel(); commit(); redraw(); return true;
  }

  /* ======================= pointer handling ======================= */
  function bindCanvas() {
    cv.addEventListener('pointerdown', onDown);
    cv.addEventListener('pointermove', onMove);
    cv.addEventListener('pointerup', onUp);
    cv.addEventListener('pointercancel', onUp);
    cv.addEventListener('dblclick', (e) => { if (S.tool === 'geometry' && S.geo.tab === 'tools') { const [sx, sy] = pos(e); geo.dbl(sx, sy); } });
    cv.addEventListener('wheel', (e) => {
      e.preventDefault();
      const [sx, sy] = pos(e);
      if (e.ctrlKey || e.metaKey) zoomAt(sx, sy, Math.exp(-e.deltaY * 0.0022));
      else { const v = V(); v.x += e.deltaX / v.k; v.y += e.deltaY / v.k; redraw(); }
    }, { passive: false });
    cv.addEventListener('contextmenu', (e) => e.preventDefault());
  }
  const pos = (e) => { const r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  function zoomAt(sx, sy, f) {
    const v = V(), [wx, wy] = s2w(sx, sy), k = clamp(v.k * f, 0.15, 5);
    v.k = k; v.x = wx - sx / k; v.y = wy - sy / k; placeSelBar(); redraw();
  }
  WB.zoomBy = (f) => zoomAt(W / 2, H / 2, f);

  const instruments = () => B().items.filter(D.isInstrument);
  const instrActive = () => S.tool === 'select' || (S.tool === 'geometry' && S.geo.tab === 'instruments');

  function onDown(e) {
    if (e.button > 1) return;
    cv.setPointerCapture(e.pointerId);
    const [sx, sy] = pos(e);
    pointers.set(e.pointerId, [sx, sy]);
    if (pop.classList.contains('open')) closePopover();
    if (pointers.size === 2) { startPinch(); return; }
    const [wx, wy] = s2w(sx, sy), k = V().k;
    if (e.button === 1) { cur = { type: 'pan', last: [sx, sy] }; return; }

    // instruments take priority when the tool lets you handle them
    if (instrActive()) {
      const list = instruments();
      for (let i = list.length - 1; i >= 0; i--) {
        const part = D.instrHit(list[i], wx, wy, 6 / k);
        if (part) { cur = { type: 'instr', it: list[i], part, last: [wx, wy], moved: false }; return; }
      }
    }
    switch (S.tool) {
      case 'move': cur = { type: 'pan', last: [sx, sy] }; break;
      case 'pen': startPen(wx, wy, e); break;
      case 'eraser':
        if (S.eraser.mode === 'erase') { cur = { type: 'erase', changed: false, at: [sx, sy] }; if (eraseAt(wx, wy)) cur.changed = true; redraw(); }
        else cur = { type: 'region', mode: 'lasso', pts: [[wx, wy]], purpose: 'erase' };
        break;
      case 'select': {
        const bb = selBox();
        if (bb && wx >= bb.x && wx <= bb.x + bb.w && wy >= bb.y && wy <= bb.y + bb.h) {
          cur = { type: 'selmove', last: [wx, wy], acc: [0, 0], applied: [0, 0], bb0: bb, moved: false };
          break;
        }
        clearSel();
        cur = { type: 'region', mode: S.select.mode, pts: S.select.mode === 'rect' ? [[wx, wy], [wx, wy]] : [[wx, wy]], purpose: 'select' };
        break;
      }
      case 'geometry':
        if (S.geo.tab === 'shapes') startShape(wx, wy, e);
        else if (S.geo.tab === 'tools') { if (!geo.down(sx, sy, e)) cur = { type: 'pan', last: [sx, sy] }; else cur = { type: 'geo' }; }
        else cur = { type: 'pan', last: [sx, sy] };
        break;
      case 'text': cur = { type: 'textclick', at: [sx, sy], w: [wx, wy] }; break;
    }
    redraw();
  }

  function onMove(e) {
    const [sx, sy] = pos(e);
    if (pointers.has(e.pointerId)) pointers.set(e.pointerId, [sx, sy]);
    if (pointers.size === 2) { doPinch(); return; }
    if (!cur) { if (S.tool === 'geometry' && S.geo.tab === 'tools') geo.move(sx, sy); cursorAt = [sx, sy]; if (S.tool === 'eraser') redraw(); return; }
    cursorAt = [sx, sy];
    const [wx, wy] = s2w(sx, sy), k = V().k;
    switch (cur.type) {
      case 'pan': { const v = V(); v.x -= (sx - cur.last[0]) / v.k; v.y -= (sy - cur.last[1]) / v.k; cur.last = [sx, sy]; placeSelBar(); break; }
      case 'pen': penMove(e, wx, wy, sx, sy); break;
      case 'shape': shapeMove(wx, wy, e.shiftKey); break;
      case 'erase': { if (eraseAt(wx, wy)) cur.changed = true; break; }
      case 'region': if (cur.mode === 'rect') cur.pts[1] = [wx, wy]; else cur.pts.push([wx, wy]); break;
      case 'selmove': selMove(wx, wy); break;
      case 'instr': instrMove(wx, wy); break;
      case 'geo': geo.move(sx, sy); break;
    }
    redraw();
  }
  let cursorAt = null;

  function onUp(e) {
    pointers.delete(e.pointerId);
    if (pinch && pointers.size < 2) { pinch = null; cur = null; return; }
    const [sx, sy] = pos(e);
    if (!cur) return;
    const c = cur; cur = null;
    clearTimeout(c.hold);
    switch (c.type) {
      case 'pen': finishPen(c); break;
      case 'shape': finishShape(c); break;
      case 'erase': if (c.changed) commit(); break;
      case 'region': finishRegion(c); break;
      case 'selmove': if (c.moved) { commit(); } showSelBar(); guides = []; break;
      case 'instr': if (c.moved) commit(); break;
      case 'geo': geo.up(); break;
      case 'textclick': if (Math.hypot(sx - c.at[0], sy - c.at[1]) < 6) startText(c.w[0], c.w[1]); break;
      case 'pan': break;
    }
    redraw();
  }

  /* ---------- pinch zoom / two-finger pan ---------- */
  let pinch = null;
  function startPinch() {
    cur = null;
    const p = [...pointers.values()], v = V();
    pinch = { d: Math.hypot(p[0][0] - p[1][0], p[0][1] - p[1][1]), k: v.k, c: [(p[0][0] + p[1][0]) / 2, (p[0][1] + p[1][1]) / 2] };
    pinch.w = s2w(pinch.c[0], pinch.c[1]);
  }
  function doPinch() {
    if (!pinch) return;
    const p = [...pointers.values()], d = Math.hypot(p[0][0] - p[1][0], p[0][1] - p[1][1]), c = [(p[0][0] + p[1][0]) / 2, (p[0][1] + p[1][1]) / 2];
    const v = V(); v.k = clamp(pinch.k * (d / pinch.d), 0.15, 5);
    v.x = pinch.w[0] - c[0] / v.k; v.y = pinch.w[1] - c[1] / v.k;
    placeSelBar(); redraw();
  }

  /* ---------- pen with smart ink ---------- */
  function startPen(wx, wy, e) {
    const k = V().k, edges = D.edges(instruments());
    let edge = null, p = [wx, wy];
    edges.forEach((ed) => { const pr = D.project(ed, wx, wy); if (pr.d < 12 / k && (!edge || pr.d < edge.d)) edge = { ed, d: pr.d, pr }; });
    if (edge) { p = [edge.pr.x, edge.pr.y]; }
    cur = { type: 'pen', pts: [p[0], p[1]], edge: edge && edge.ed, rec: null, anchor: [e.clientX, e.clientY], hold: null };
    armHold();
  }
  function armHold() {
    clearTimeout(cur.hold);
    if (!S.smart.ink || cur.edge) return;
    cur.hold = setTimeout(() => {
      if (!cur || cur.type !== 'pen') return;
      const rec = D.recognize(cur.pts, V().k);
      if (rec) { cur.rec = rec; PX.toast('Snapped to ' + rec.label.toLowerCase()); redraw(); }
    }, 520);
  }
  function penMove(e, wx, wy, sx, sy) {
    const k = V().k, list = (e.getCoalescedEvents && e.getCoalescedEvents()) || [e];
    list.forEach((ev) => {
      let [px, py] = s2w(...pos(ev));
      if (cur.edge) {
        const pr = D.project(cur.edge, px, py);
        if (pr.d < 34 / k) { px = pr.x; py = pr.y; } else cur.edge = null;
      }
      const n = cur.pts.length;
      if (Math.hypot(px - cur.pts[n - 2], py - cur.pts[n - 1]) >= 0.9 / k) cur.pts.push(px, py);
    });
    // moving after a snap preview means the user is still drawing: drop the preview
    if (Math.hypot(e.clientX - cur.anchor[0], e.clientY - cur.anchor[1]) > 5) { cur.anchor = [e.clientX, e.clientY]; cur.rec = null; armHold(); }
  }
  function finishPen(c) {
    if (c.rec) {
      const it = { ...c.rec, id: PX.uid(), color: S.pen.color, w: Math.max(3, S.pen.size) }; delete it.label;
      B().items.push(it); commit(); return;
    }
    let pts = c.pts;
    if (pts.length === 2) pts = [pts[0], pts[1]];
    else if (S.smart.smooth && !c.edge && pts.length > 8) pts = D.smooth(pts, 2);
    B().items.push({ id: PX.uid(), t: 'pen', pts: pts.map((v) => +v.toFixed(2)), color: S.pen.color, size: S.pen.size });
    commit();
  }

  /* ---------- eraser ---------- */
  function eraseAt(wx, wy) {
    const r = S.eraser.size / 2 / V().k, step = Math.max(1.5, 3 / V().k);
    let changed = false;
    const out = [];
    B().items.forEach((it) => {
      if (it.t !== 'pen') { out.push(it); return; }                          // only freehand strokes are erasable
      const bb = D.bbox(it);
      if (wx < bb.x - r || wx > bb.x + bb.w + r || wy < bb.y - r || wy > bb.y + bb.h + r) { out.push(it); return; }
      const pts = D.resample(it.pts, step);
      let run = [], hit = false; const runs = [];
      for (let i = 0; i < pts.length; i += 2) {
        if (Math.hypot(pts[i] - wx, pts[i + 1] - wy) <= r + it.size / 2) { hit = true; if (run.length) runs.push(run); run = []; }
        else run.push(pts[i], pts[i + 1]);
      }
      if (run.length) runs.push(run);
      if (!hit) { out.push(it); return; }
      changed = true;
      runs.forEach((rn) => { if (rn.length >= 4) out.push({ ...it, id: PX.uid(), pts: rn }); });
    });
    if (changed) B().items = out;
    return changed;
  }

  /* ---------- regions (lasso / marquee / select & erase) ---------- */
  function finishRegion(c) {
    if (c.mode === 'lasso' && c.pts.length < 3) return;
    const hits = regionHits(c);
    if (c.purpose === 'erase') {
      const any = hits.ids.size || hits.pts.size || hits.imgs.size;
      if (any) {
        B().items = B().items.filter((it) => !hits.ids.has(it.id));
        hits.pts.forEach((id) => geo.get(id) && geo.remove(id));
        hits.imgs.forEach((id) => geo.get(id) && geo.remove(id));
        B().geo = geo.store; commit();
      }
      return;
    }
    sel = { ids: hits.ids, pts: hits.pts };
    if (hasSel()) showSelBar();
  }
  let guides = [];
  function selMove(wx, wy) {
    const c = cur, dx = wx - c.last[0], dy = wy - c.last[1];
    c.last = [wx, wy]; c.acc[0] += dx; c.acc[1] += dy; c.moved = true;
    let tx = c.acc[0], ty = c.acc[1];
    guides = [];
    if (S.smart.guides) {                                      // smart alignment guides + magnetic snap (6 px)
      const k = V().k, tol = 6 / k, bb = { x: c.bb0.x + tx, y: c.bb0.y + ty, w: c.bb0.w, h: c.bb0.h };
      const others = [];
      B().items.forEach((it) => { if (!sel.ids.has(it.id)) others.push(D.bbox(it)); });
      geo.store.objs.forEach((o) => { if (o.type === 'pt' && o._g && !sel.pts.has(o.id)) others.push({ x: o._g.x, y: o._g.y, w: 0, h: 0 }); });
      const xs = [bb.x, bb.x + bb.w / 2, bb.x + bb.w], ys = [bb.y, bb.y + bb.h / 2, bb.y + bb.h];
      let bx = null, by = null;
      others.forEach((o) => {
        [o.x, o.x + o.w / 2, o.x + o.w].forEach((ox) => xs.forEach((mx) => { const d = ox - mx; if (Math.abs(d) < tol && (!bx || Math.abs(d) < Math.abs(bx.d))) bx = { d, at: ox }; }));
        [o.y, o.y + o.h / 2, o.y + o.h].forEach((oy) => ys.forEach((my) => { const d = oy - my; if (Math.abs(d) < tol && (!by || Math.abs(d) < Math.abs(by.d))) by = { d, at: oy }; }));
      });
      if (bx) { tx += bx.d; guides.push({ v: bx.at }); }
      if (by) { ty += by.d; guides.push({ h: by.at }); }
    }
    const mx = tx - c.applied[0], my = ty - c.applied[1];
    c.applied = [tx, ty];
    B().items.forEach((it) => { if (sel.ids.has(it.id)) D.translate(it, mx, my); });
    sel.pts.forEach((id) => { const o = geo.get(id); if (o && !o.def) { o.x += mx; o.y += my; } });
    geo.recompute(); placeSelBar();
  }
  function instrMove(wx, wy) {
    const c = cur, it = c.it; c.moved = true;
    if (c.part === 'move') { it.x += wx - c.last[0]; it.y += wy - c.last[1]; c.last = [wx, wy]; }
    else if (it.t === 'compass') { it.r = clamp(Math.hypot(wx - it.x, wy - it.y), 40, 420); it.a = Math.atan2(wy - it.y, wx - it.x); }
    else it.a = Math.atan2(wy - it.y, wx - it.x);
  }

  /* ---------- geometry shapes (click & drag, with live readout) ---------- */
  const LINEKINDS = new Set(['line', 'dline', 'arrow', 'darrow']);
  function startShape(wx, wy, e) {
    const k = V().k, p = snapShapePoint(wx, wy, true);
    cur = { type: 'shape', kind: S.geo.shape, x1: p[0], y1: p[1], x2: p[0], y2: p[1], sx: [e.clientX, e.clientY], note: '' };
  }
  /** magnetic snapping: instrument edges, existing geometry points, grid */
  function snapShapePoint(wx, wy, first) {
    const k = V().k;
    let best = null;
    D.edges(instruments()).forEach((ed) => { const pr = D.project(ed, wx, wy); if (pr.d < 10 / k && (!best || pr.d < best.d)) best = { x: pr.x, y: pr.y, d: pr.d, note: 'Snapped to instrument' }; });
    if (!best) geo.store.objs.forEach((o) => { if (o.type === 'pt' && o._g) { const d = Math.hypot(o._g.x - wx, o._g.y - wy); if (d < 10 / k && (!best || d < best.d)) best = { x: o._g.x, y: o._g.y, d, note: 'Snapped to point ' + o.label }; } });
    if (!best && (S.smart.grid || B().bg.pattern === 'grid')) { const g = 20; best = { x: Math.round(wx / g) * g, y: Math.round(wy / g) * g, d: 0, note: 'Grid' }; }
    if (best) { cur && (cur.note = best.note); return [best.x, best.y]; }
    return [wx, wy];
  }
  function shapeMove(wx, wy, shift) {
    const c = cur, k = V().k;
    let [x, y] = snapShapePoint(wx, wy);
    const noteFromSnap = c.note;
    c.note = noteFromSnap && /Snapped|Grid/.test(noteFromSnap) ? noteFromSnap : '';
    if (LINEKINDS.has(c.kind)) {
      let dx = x - c.x1, dy = y - c.y1, L = Math.hypot(dx, dy), a = Math.atan2(dy, dx);
      const step = Math.PI / 12, sn = Math.round(a / step) * step;
      if (shift || Math.abs(a - sn) < 0.07) { a = sn; x = c.x1 + L * Math.cos(a); y = c.y1 + L * Math.sin(a); c.note = Math.round((-a * 180) / Math.PI) + '° snap'; }
    } else {
      const w = x - c.x1, hh = y - c.y1;
      if (['rect', 'ellipse', 'cuboid'].includes(c.kind) && (shift || (Math.abs(Math.abs(w) - Math.abs(hh)) < 0.06 * Math.max(Math.abs(w), Math.abs(hh), 1) && Math.abs(w) > 20))) {
        const s = Math.max(Math.abs(w), Math.abs(hh)); x = c.x1 + Math.sign(w || 1) * s; y = c.y1 + Math.sign(hh || 1) * s;
        c.note = c.kind === 'rect' ? 'Square' : c.kind === 'ellipse' ? 'Circle' : 'Cube-like';
      }
    }
    c.x2 = x; c.y2 = y;
  }
  function finishShape(c) {
    let { x1, y1, x2, y2 } = c;
    if (Math.hypot(x2 - x1, y2 - y1) < 6 / V().k) {                         // a simple click places a default-sized shape
      const w = LINEKINDS.has(c.kind) ? 140 : 130, hh = LINEKINDS.has(c.kind) ? 0 : 100;
      x2 = x1 + w; y2 = y1 + hh;
    }
    B().items.push({ id: PX.uid(), t: 'shape', kind: c.kind, x1, y1, x2, y2, color: S.geo.color, w: 3 });
    commit();
  }
  function readout(c) {
    const f = (v) => (Math.abs(v / CM) >= 10 ? (v / CM).toFixed(1) : (v / CM).toFixed(2));
    const dx = c.x2 - c.x1, dy = c.y2 - c.y1;
    let t;
    if (LINEKINDS.has(c.kind)) t = `${f(Math.hypot(dx, dy))} cm · ${Math.round((Math.atan2(-dy, dx) * 180) / Math.PI)}°`;
    else if (c.kind === 'circle') t = `r ${f(Math.max(Math.abs(dx), Math.abs(dy)) / 2)} cm`;
    else t = `${f(Math.abs(dx))} × ${f(Math.abs(dy))} cm`;
    return c.note ? `${t}  ·  ${c.note}` : t;
  }

  /* ---------- text ---------- */
  function startText(wx, wy, existing) {
    finishText();
    let it = existing;
    if (!it) {
      const list = B().items.filter((i) => i.t === 'text');
      it = list.reverse().find((t) => { const bb = D.bbox(t); return wx >= bb.x - 4 && wx <= bb.x + bb.w + 4 && wy >= bb.y - 4 && wy <= bb.y + bb.h + 4; });
      if (it) { Object.assign(S.text, { font: it.font, size: it.size, color: it.color, b: it.b, i: it.i, u: it.u, s: it.s, sh: it.sh, align: it.align }); }
    }
    const t = it || { id: 0, t: 'text', x: wx, y: wy, text: '' };
    if (it) it._editing = true;
    const ta = h('textarea', { class: 'wb-text', rows: 1, spellcheck: 'false', 'aria-label': 'Text' });
    ta.value = t.text;
    textEd = { ta, it: it || null, x: t.x, y: t.y };
    layer.append(ta);
    styleTextarea();
    ta.addEventListener('input', () => { sizeTextarea(); });
    ta.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Escape') { ta.value = it ? it.text : ''; finishText(); } });
    ta.addEventListener('blur', () => setTimeout(finishText, 0));
    setTimeout(() => { ta.focus(); ta.select(); sizeTextarea(); }, 0);
    redraw();
  }
  function styleTextarea() {
    if (!textEd) return;
    const T = S.text, k = V().k, ta = textEd.ta, p = w2s(textEd.x, textEd.y);
    Object.assign(ta.style, {
      left: p[0] + 'px', top: p[1] + 'px', font: `${T.i ? 'italic ' : ''}${T.b ? '700 ' : '500 '}${T.size * 2 * k}px "${T.font}", Quicksand, sans-serif`,
      color: T.color, textAlign: T.align === 'justify' ? 'justify' : T.align, textDecoration: [T.u ? 'underline' : '', T.s ? 'line-through' : ''].join(' ').trim() || 'none',
      textShadow: T.sh ? '2px 2px 4px rgba(0,0,0,.35)' : 'none', lineHeight: '1.3',
    });
    sizeTextarea();
  }
  function sizeTextarea() { if (!textEd) return; const ta = textEd.ta; ta.style.height = 'auto'; ta.style.width = '10px'; ta.style.height = ta.scrollHeight + 'px'; ta.style.width = Math.max(40, ta.scrollWidth + 6) + 'px'; }
  function applyTextStyle() { if (textEd) styleTextarea(); else if (hasSel() && false) { /* style of selected text */ } }
  function finishText() {
    if (!textEd) return;
    const { ta, it, x, y } = textEd; textEd = null;
    const val = ta.value.replace(/\s+$/, ''); ta.remove();
    const T = S.text;
    if (it) {
      delete it._editing;
      if (!val.trim()) B().items = B().items.filter((q) => q !== it);
      else Object.assign(it, { text: val, font: T.font, size: T.size, color: T.color, b: T.b, i: T.i, u: T.u, s: T.s, sh: T.sh, align: T.align });
      delete it._w; commit();
    } else if (val.trim()) {
      B().items.push({ id: PX.uid(), t: 'text', x, y, text: val, font: T.font, size: T.size, color: T.color, b: T.b, i: T.i, u: T.u, s: T.s, sh: T.sh, align: T.align });
      commit(); suggestPlot(val);
    }
    redraw();
  }
  /** cross-workspace intelligence: a written equation can be plotted in the Graph Calculator */
  function suggestPlot(text) {
    const t = text.trim();
    if (!PX.graph || t.includes('\n') || t.length > 60 || !/[=<>]/.test(t)) return;
    const a = PX.graph.test(t);
    if (a && ['func', 'implicit', 'vline', 'polar', 'ineq'].includes(a)) PX.toast(`Plot "${t}" in the Graph Calculator?`, { label: 'Plot', fn: () => { PX.graph.addExpression(t); PX.app.setWorkspace('graph'); } });
  }

  /* ======================= keyboard ======================= */
  function bindKeys() {
    document.addEventListener('keydown', (e) => {
      if (!PX.app || !PX.app.isVisible('whiteboard') || PX.app.focus === 'graph') return;
      if (/input|textarea|select/i.test(e.target.tagName) || e.target.isContentEditable) return;
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); return; }
      if (mod && e.key.toLowerCase() === 'y') { e.preventDefault(); redo(); return; }
      if (mod && e.key.toLowerCase() === 'd') { e.preventDefault(); duplicateSel(); return; }
      if (S.tool === 'geometry' && S.geo.tab === 'tools' && geo.key(e)) { e.preventDefault(); syncGeoList(); return; }
      if (e.key === 'Delete' || e.key === 'Backspace') { if (deleteSel()) e.preventDefault(); }
      if (e.key === 'Escape') { closePopover(); clearSel(); redraw(); }
    });
  }

  /* ======================= rendering ======================= */
  function lum(hex) { const n = parseInt(hex.slice(1), 16); return (0.299 * (n >> 16) + 0.587 * (n >> 8 & 255) + 0.114 * (n & 255)) / 255; }
  function drawBackdrop(g, bg, w, hh, view) {
    g.fillStyle = bg.color; g.fillRect(0, 0, w, hh);
    if (bg.image) {
      if (!bg._img || bg._src !== bg.image) { bg._img = new Image(); bg._src = bg.image; bg._img.onload = redraw; bg._img.src = bg.image; }
      if (bg._img.complete && bg._img.width) {
        const s = Math.max(w / bg._img.width, hh / bg._img.height), iw = bg._img.width * s, ih = bg._img.height * s;
        g.drawImage(bg._img, (w - iw) / 2, (hh - ih) / 2, iw, ih);
      }
    }
    if (bg.pattern !== 'none') {
      const dark = lum(bg.color) < 0.45, sp = 40 * view.k;
      if (sp < 8) return;
      g.save(); g.strokeStyle = dark ? 'rgba(255,255,255,.16)' : 'rgba(0,4,85,.14)'; g.fillStyle = g.strokeStyle; g.lineWidth = 1;
      const ox = (-view.x * view.k) % sp, oy = (-view.y * view.k) % sp;
      if (bg.pattern === 'grid') { g.beginPath(); for (let x = ox; x < w; x += sp) { g.moveTo(x, 0); g.lineTo(x, hh); } for (let y = oy; y < hh; y += sp) { g.moveTo(0, y); g.lineTo(w, y); } g.stroke(); }
      else if (bg.pattern === 'dots') { for (let x = ox; x < w; x += sp) for (let y = oy; y < hh; y += sp) { g.beginPath(); g.arc(x, y, 1.6, 0, Math.PI * 2); g.fill(); } }
      else if (bg.pattern === 'lines') { g.beginPath(); for (let y = oy; y < hh; y += sp) { g.moveTo(0, y); g.lineTo(w, y); } g.stroke(); }
      g.restore();
    }
  }
  /** Paint a whole board into a context (screen or export). */
  function paint(g, b, view, w, hh, forExport) {
    drawBackdrop(g, b.bg, w, hh, view);
    g.save(); g.translate(-view.x * view.k, -view.y * view.k); g.scale(view.k, view.k);
    b.items.filter((i) => !D.isInstrument(i)).forEach((it) => D.drawItem(g, it, redraw));
    g.restore();
    geo.draw(g);
    g.save(); g.translate(-view.x * view.k, -view.y * view.k); g.scale(view.k, view.k);
    b.items.filter(D.isInstrument).forEach((it) => D.drawItem(g, it, redraw));
    g.restore();
  }
  function draw() {
    if (!W) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    const b = B(), v = b.view;
    paint(ctx, b, v, W, H, false);

    // ----- live previews in world space -----
    ctx.save(); ctx.translate(-v.x * v.k, -v.y * v.k); ctx.scale(v.k, v.k);
    if (cur && cur.type === 'pen') {
      if (cur.rec) { ctx.globalAlpha = 0.95; D.drawItem(ctx, { ...cur.rec, color: '#4f5bff', w: Math.max(3, S.pen.size) }); ctx.globalAlpha = 1; }
      else D.drawItem(ctx, { t: 'pen', pts: cur.pts, color: S.pen.color, size: S.pen.size });
    }
    if (cur && cur.type === 'shape') D.drawItem(ctx, { t: 'shape', kind: cur.kind, x1: cur.x1, y1: cur.y1, x2: cur.x2, y2: cur.y2, color: S.geo.color, w: 3 });
    ctx.restore();

    // ----- selection, guides, regions, eraser ring (screen space) -----
    const bb = hasSel() ? selBox() : null;
    if (bb) {
      const p = w2s(bb.x, bb.y), q = w2s(bb.x + bb.w, bb.y + bb.h);
      ctx.save(); ctx.strokeStyle = '#4f5bff'; ctx.fillStyle = 'rgba(79,91,255,.07)'; ctx.lineWidth = 1.5; ctx.setLineDash([6, 4]);
      ctx.fillRect(p[0] - 5, p[1] - 5, q[0] - p[0] + 10, q[1] - p[1] + 10); ctx.strokeRect(p[0] - 5, p[1] - 5, q[0] - p[0] + 10, q[1] - p[1] + 10); ctx.restore();
    }
    if (guides.length && cur && cur.type === 'selmove') {
      ctx.save(); ctx.strokeStyle = '#ff2d9b'; ctx.lineWidth = 1; ctx.setLineDash([4, 4]);
      guides.forEach((g) => { ctx.beginPath(); if (g.v != null) { const x = w2s(g.v, 0)[0]; ctx.moveTo(x, 0); ctx.lineTo(x, H); } else { const y = w2s(0, g.h)[1]; ctx.moveTo(0, y); ctx.lineTo(W, y); } ctx.stroke(); });
      ctx.restore();
    }
    if (cur && cur.type === 'region') {
      ctx.save(); ctx.strokeStyle = cur.purpose === 'erase' ? '#ff3b6b' : '#4f5bff'; ctx.fillStyle = cur.purpose === 'erase' ? 'rgba(255,59,107,.08)' : 'rgba(79,91,255,.08)'; ctx.lineWidth = 1.6; ctx.setLineDash([6, 4]);
      ctx.beginPath();
      if (cur.mode === 'rect') { const a = w2s(...cur.pts[0]), c2 = w2s(...cur.pts[1]); ctx.rect(a[0], a[1], c2[0] - a[0], c2[1] - a[1]); }
      else { cur.pts.forEach((pt, i) => { const s = w2s(pt[0], pt[1]); i ? ctx.lineTo(s[0], s[1]) : ctx.moveTo(s[0], s[1]); }); ctx.closePath(); }
      ctx.fill(); ctx.stroke(); ctx.restore();
    }
    if (S.tool === 'eraser' && S.eraser.mode === 'erase' && cursorAt) {
      ctx.save(); ctx.strokeStyle = '#000455'; ctx.fillStyle = 'rgba(0,4,85,.06)'; ctx.lineWidth = 1.4;
      ctx.beginPath(); ctx.arc(cursorAt[0], cursorAt[1], S.eraser.size / 2, 0, Math.PI * 2); ctx.fill(); ctx.stroke(); ctx.restore();
    }
    if (cur && cur.type === 'shape') drawReadout(readout(cur), w2s(cur.x2, cur.y2));
    if (cur && cur.type === 'pen' && cur.rec) drawReadout('✓ ' + cur.rec.label, w2s(cur.pts[cur.pts.length - 2], cur.pts[cur.pts.length - 1]));
    if (cur && cur.type === 'pen' && cur.edge) drawReadout('Snapped to edge', w2s(cur.pts[cur.pts.length - 2], cur.pts[cur.pts.length - 1]));
    if (textEd) styleTextarea();
  }
  function drawReadout(text, p) {
    ctx.save(); ctx.font = '600 12px Quicksand, sans-serif';
    const w = ctx.measureText(text).width + 16, x = clamp(p[0] + 14, 6, W - w - 6), y = clamp(p[1] + 14, 6, H - 90);
    ctx.fillStyle = 'rgba(0,4,85,.9)'; ctx.beginPath(); ctx.roundRect(x, y, w, 24, 8); ctx.fill();
    ctx.fillStyle = '#fff'; ctx.textBaseline = 'middle'; ctx.fillText(text, x + 8, y + 12.5); ctx.restore();
  }

  /* ======================= "More" dialog ======================= */
  const PRESETS = {
    'Graph paper': (g, w, hh) => { g.fillStyle = '#f4fbff'; g.fillRect(0, 0, w, hh); g.strokeStyle = 'rgba(40,120,200,.25)'; for (let x = 0; x < w; x += 24) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, hh); g.stroke(); } for (let y = 0; y < hh; y += 24) { g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke(); } },
    'Ruled paper': (g, w, hh) => { g.fillStyle = '#fffdf2'; g.fillRect(0, 0, w, hh); g.strokeStyle = 'rgba(60,110,200,.3)'; for (let y = 60; y < hh; y += 34) { g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke(); } g.strokeStyle = 'rgba(220,60,60,.45)'; g.beginPath(); g.moveTo(110, 0); g.lineTo(110, hh); g.stroke(); },
    Blueprint: (g, w, hh) => { g.fillStyle = '#0d3b78'; g.fillRect(0, 0, w, hh); g.strokeStyle = 'rgba(255,255,255,.18)'; for (let x = 0; x < w; x += 30) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, hh); g.stroke(); } for (let y = 0; y < hh; y += 30) { g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke(); } },
    Chalkboard: (g, w, hh) => { const gr = g.createRadialGradient(w / 2, hh / 2, 50, w / 2, hh / 2, w * 0.7); gr.addColorStop(0, '#31473f'); gr.addColorStop(1, '#1d2b26'); g.fillStyle = gr; g.fillRect(0, 0, w, hh); },
    Sunrise: (g, w, hh) => { const gr = g.createLinearGradient(0, 0, 0, hh); gr.addColorStop(0, '#ffe7c2'); gr.addColorStop(1, '#ffb8c9'); g.fillStyle = gr; g.fillRect(0, 0, w, hh); },
    Mint: (g, w, hh) => { const gr = g.createLinearGradient(0, 0, w, hh); gr.addColorStop(0, '#e1fff3'); gr.addColorStop(1, '#c9e8ff'); g.fillStyle = gr; g.fillRect(0, 0, w, hh); },
  };
  const presetCache = {};
  function presetURL(name) {
    if (presetCache[name]) return presetCache[name];
    const c = document.createElement('canvas'); c.width = 1280; c.height = 800;
    PRESETS[name](c.getContext('2d'), c.width, c.height);
    return (presetCache[name] = c.toDataURL('image/jpeg', 0.82));
  }
  const BG_COLORS = ['#ffffff', '#fff7e0', '#eef1fb', '#e6f6ea', '#ffe9ef', '#1d2433', '#000455', 'custom'];

  function openMore() {
    closePopover();
    dlg.innerHTML = ''; dlg.classList.add('open');
    const close = () => { dlg.classList.remove('open'); dlg.innerHTML = ''; };
    const section = (title, ...kids) => h('section', { class: 'dg-sec' }, h('h3', null, title), ...kids);
    const toggle = (label, key, note) => { const b = h('button', { class: 'dg-tog' + (S.smart[key] ? ' on' : ''), type: 'button', role: 'switch', 'aria-checked': S.smart[key], onclick: () => { S.smart[key] = !S.smart[key]; b.classList.toggle('on', S.smart[key]); b.setAttribute('aria-checked', S.smart[key]); PX.app.changed(); } }, h('span', { class: 'knob' }), h('span', { class: 'tl' }, label, note ? h('small', null, note) : null)); return b; };

    const bg = B().bg;
    const colorRow = swatches(BG_COLORS, () => bg.color, (c) => { bg.color = c; bg.image = null; redraw(); PX.app.changed(); });
    const pats = h('div', { class: 'chips' }, [['none', 'None'], ['grid', 'Grid'], ['dots', 'Dots'], ['lines', 'Lines']].map(([id, l]) => h('button', { class: 'chip' + (bg.pattern === id ? ' on' : ''), type: 'button', 'data-p': id, onclick: () => { bg.pattern = id; $$('.chip', pats).forEach((c) => c.classList.toggle('on', c.dataset.p === id)); redraw(); PX.app.changed(); } }, l)));
    const presets = h('div', { class: 'presets' }, Object.keys(PRESETS).map((n) => h('button', { class: 'preset', type: 'button', title: n, style: { backgroundImage: `url(${presetURL(n)})` }, onclick: () => { bg.image = presetURL(n); redraw(); PX.app.changed(); } }, h('span', null, n))));
    const up = h('button', { class: 'dg-btn', type: 'button', onclick: () => {
      const inp = h('input', { type: 'file', accept: 'image/*' });
      inp.onchange = () => { const f = inp.files[0]; if (!f) return; const fr = new FileReader(); fr.onload = () => { const im = new Image(); im.onload = () => { const k = Math.min(1, 1600 / Math.max(im.width, im.height)), c = document.createElement('canvas'); c.width = im.width * k; c.height = im.height * k; c.getContext('2d').drawImage(im, 0, 0, c.width, c.height); bg.image = c.toDataURL('image/jpeg', 0.85); redraw(); PX.app.changed(); }; im.src = fr.result; }; fr.readAsDataURL(f); };
      inp.click();
    } }, h('span', { html: PX.icon('image', 32) }), 'Upload image');
    const clearImg = h('button', { class: 'dg-btn ghost', type: 'button', onclick: () => { bg.image = null; redraw(); PX.app.changed(); } }, 'Remove image');

    const split = h('button', { class: 'dg-btn wide' + (PX.app.split ? ' on' : ''), type: 'button', onclick: () => { PX.app.setSplit(!PX.app.split); close(); } }, h('span', { html: PX.icon('chart', 36) }), PX.app.split ? 'Close split-screen' : 'Split with Graph Calculator');

    const utils = h('div', { class: 'dg-row' },
      h('button', { class: 'dg-btn', type: 'button', onclick: () => { B().view = { x: 0, y: 0, k: 1 }; redraw(); close(); } }, 'Reset view'),
      h('button', { class: 'dg-btn', type: 'button', onclick: () => { fitContent(); close(); } }, 'Fit to content'),
      h('button', { class: 'dg-btn', type: 'button', onclick: () => { if (PX.graph && PX.graph.snapshot) { insertImage(PX.graph.snapshot()); close(); } } }, 'Insert graph snapshot'));

    dlg.append(h('div', { class: 'dg-scrim', onclick: close }),
      h('div', { class: 'dg glass', role: 'dialog', 'aria-label': 'More' },
        h('div', { class: 'pop-head' }, h('span', { class: 'pop-title' }, 'MORE'), h('button', { class: 'pop-x', 'aria-label': 'Close', html: PX.icon('close', 40), onclick: close })),
        section('Backdrop', h('div', { class: 'pop-lab' }, 'Colour'), colorRow, h('div', { class: 'pop-lab' }, 'Pattern'), pats, h('div', { class: 'pop-lab' }, 'Images'), presets, h('div', { class: 'dg-row' }, up, clearImg)),
        section('Split-screen', split),
        section('Smart tools', toggle('Smart ink', 'ink', 'Hold at the end of a stroke to snap lines, circles and polygons'), toggle('Stroke smoothing', 'smooth'), toggle('Snap to grid', 'grid', 'Shapes snap to a 20 px grid'), toggle('Alignment guides', 'guides', 'Magnetic guides while moving a selection')),
        section('Utilities', utils)));
  }
  function insertImage(canvas) {
    if (!canvas) return;
    const k = V().k, c = s2w(W / 2, H / 2), w = Math.min(canvas.width, 520 / k * 1), hh = (w * canvas.height) / canvas.width;
    B().items.push({ id: PX.uid(), t: 'img', x: c[0] - w / 2, y: c[1] - hh / 2, w, h: hh, src: canvas.toDataURL('image/png') });
    commit(); redraw(); PX.toast('Snapshot inserted');
  }
  function fitContent() {
    const b = B(); let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    b.items.forEach((it) => { const bb = D.bbox(it); x0 = Math.min(x0, bb.x); y0 = Math.min(y0, bb.y); x1 = Math.max(x1, bb.x + bb.w); y1 = Math.max(y1, bb.y + bb.h); });
    if (x0 > x1) { b.view = { x: 0, y: 0, k: 1 }; return redraw(); }
    const k = clamp(Math.min((W - 120) / (x1 - x0 || 1), (H - 220) / (y1 - y0 || 1)), 0.15, 3);
    b.view = { k, x: x0 - (W / k - (x1 - x0)) / 2, y: y0 - (H / k - (y1 - y0)) / 2 - 20 / k };
    redraw();
  }

  /* ======================= files ======================= */
  const strip = (b) => ({ items: JSON.parse(JSON.stringify(b.items, (k, v) => (k[0] === '_' ? undefined : v))), geo: JSON.parse(geo.store === b.geo ? geo.snapshot() : JSON.stringify(b.geo, (k, v) => (k[0] === '_' ? undefined : v))), view: b.view, bg: { color: b.bg.color, pattern: b.bg.pattern, image: b.bg.image } });
  WB.serialize = () => ({ boards: S.boards.map(strip), cur: S.cur, pen: S.pen, eraser: S.eraser, text: S.text, geoSettings: { color: S.geo.color, shape: S.geo.shape }, smart: S.smart });
  WB.load = function (d) {
    if (!d || !d.boards || !d.boards.length) return;
    S.boards = d.boards.map((b) => ({ id: PX.uid(), items: b.items || [], geo: b.geo || { objs: [], seq: 0, lab: 0, plab: 0 }, view: b.view || { x: 0, y: 0, k: 1 }, bg: b.bg || { color: '#ffffff', pattern: 'none', image: null }, hist: [], hi: -1 }));
    Object.assign(S.pen, d.pen || {}); Object.assign(S.eraser, d.eraser || {}); Object.assign(S.text, d.text || {}); Object.assign(S.smart, d.smart || {});
    if (d.geoSettings) Object.assign(S.geo, d.geoSettings);
    S.cur = clamp(d.cur || 0, 0, S.boards.length - 1);
    S.boards.forEach((b) => { geo.load(b.geo); b.geo = geo.store; });
    loadBoard(S.cur);
  };
  /** Render the active board (all content, or the viewport when empty) to a PNG blob. */
  WB.exportPNG = function () {
    const b = B(), scale = 2;
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    b.items.forEach((it) => { const bb = D.bbox(it); x0 = Math.min(x0, bb.x); y0 = Math.min(y0, bb.y); x1 = Math.max(x1, bb.x + bb.w); y1 = Math.max(y1, bb.y + bb.h); });
    geo.store.objs.forEach((o) => { if (o.type === 'pt' && o._g) { x0 = Math.min(x0, o._g.x - 30); y0 = Math.min(y0, o._g.y - 30); x1 = Math.max(x1, o._g.x + 30); y1 = Math.max(y1, o._g.y + 30); } });
    let view, w, hh;
    if (x0 > x1) { view = { ...b.view }; w = W; hh = H; }
    else { const m = 40; view = { x: x0 - m, y: y0 - m, k: 1 }; w = Math.max(320, x1 - x0 + 2 * m); hh = Math.max(220, y1 - y0 + 2 * m); }
    const c = document.createElement('canvas'); c.width = Math.round(w * scale); c.height = Math.round(hh * scale);
    const g = c.getContext('2d'); g.scale(scale, scale);
    ov = { view, W: w, H: hh };
    try { paint(g, b, view, w, hh, true); } finally { ov = null; }
    return new Promise((res) => c.toBlob(res, 'image/png'));
  };
  WB.show = () => { resize(); };
})();
