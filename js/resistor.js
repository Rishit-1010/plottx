/* ==========================================================================
   PLOTTX · resistor.js
   Resistance Calculator workspace.
     • 4 / 5 / 6-band resistors, Color → Value and Value → Color
     • interactive SVG resistor (click a band to jump to its column)
     • tolerance, min/max, exact ohms, temperature drift (6-band)
     • E12 / E96 presets, E24 auto-snap and 5-band suggestion
   ========================================================================== */
(function () {
  'use strict';
  const PX = (window.PX = window.PX || {});
  const { h, $, $$ } = PX;
  const R = (PX.resistor = {});

  /* ---------- colour data (values follow the standard colour code) ---------- */
  const HEX = { Black: '#1b1b1b', Brown: '#7b3f00', Red: '#d32f2f', Orange: '#f57c00', Yellow: '#fbc02d', Green: '#388e3c', Blue: '#1976d2', Violet: '#7b1fa2', Grey: '#757575', White: '#ffffff', Gold: '#d4af37', Silver: '#bdbdbd', None: '#e8d5a5' };
  const DIGITS = ['Black', 'Brown', 'Red', 'Orange', 'Yellow', 'Green', 'Blue', 'Violet', 'Grey', 'White'];
  const MULTS = [['Black', 1, '×1Ω'], ['Brown', 10, '×10Ω'], ['Red', 100, '×100Ω'], ['Orange', 1e3, '×1kΩ'], ['Yellow', 1e4, '×10kΩ'], ['Green', 1e5, '×100kΩ'], ['Blue', 1e6, '×1MΩ'], ['Violet', 1e7, '×10MΩ'], ['Grey', 1e8, '×100MΩ'], ['White', 1e9, '×1GΩ'], ['Gold', 0.1, '×0.1Ω'], ['Silver', 0.01, '×0.01Ω']];
  const TOLS = [['Brown', 1], ['Red', 2], ['Green', 0.5], ['Blue', 0.25], ['Violet', 0.1], ['Grey', 0.05], ['Gold', 5], ['Silver', 10], ['None', 20]];
  const TCRS = [['Black', 250], ['Brown', 100], ['Red', 50], ['Orange', 15], ['Yellow', 25], ['Green', 20], ['Blue', 10], ['Violet', 5], ['Grey', 1]];
  const TOL_CHIPS = { 4: [1, 2, 5, 10, 0.5, 0.25, 0.1, 20], 5: [1, 2, 5, 10, 0.5, 0.25, 0.1, 0.05], 6: [1, 2, 0.5, 0.25, 0.1, 0.05, 5, 10] };
  const TCR_CHIPS = [250, 100, 50, 25, 15, 10];
  const E12 = [[100, 'Ω'], [220, 'Ω'], [330, 'Ω'], [1e3, 'kΩ'], [4.7e3, 'kΩ'], [1e4, 'kΩ'], [4.7e4, 'kΩ'], [1e5, 'kΩ']];
  const E96 = [1.21e3, 2.49e3, 4.75e3, 4.99e3, 10.5e3, 22.1e3, 47.5e3, 100e3];
  const E24 = [1.0, 1.1, 1.2, 1.3, 1.5, 1.6, 1.8, 2.0, 2.2, 2.4, 2.7, 3.0, 3.3, 3.6, 3.9, 4.3, 4.7, 5.1, 5.6, 6.2, 6.8, 7.5, 8.2, 9.1];
  const UNITS = { 'Ω': 1, 'kΩ': 1e3, 'MΩ': 1e6, 'GΩ': 1e9 };

  /* ---------- state ---------- */
  const DEF = { 4: ['Yellow', 'Violet', 'Red', 'Gold'], 5: ['Brown', 'Black', 'Green', 'Red', 'Brown'], 6: ['Brown', 'Black', 'Green', 'Red', 'Brown', 'Brown'] };
  const S = { n: 4, mode: 'c2v', sel: { 4: DEF[4].slice(), 5: DEF[5].slice(), 6: DEF[6].slice() }, focus: 0, input: '4.7', unit: 'kΩ', tol: 5, tcr: 100 };
  let root, view;

  /* ---------- helpers ---------- */
  const fmtNum = (v, d = 3) => String(+v.toFixed(d));
  /** 4700 → "4.7 kΩ" */
  function fmtOhm(v, d = 3) {
    const a = Math.abs(v);
    if (a >= 1e9) return fmtNum(v / 1e9, d) + ' GΩ';
    if (a >= 1e6) return fmtNum(v / 1e6, d) + ' MΩ';
    if (a >= 1e3) return fmtNum(v / 1e3, d) + ' kΩ';
    return fmtNum(v, d) + ' Ω';
  }
  const fmtExact = (v) => (+v.toFixed(2)).toLocaleString('en-US') + ' Ω';
  const mult = (c) => MULTS.find((m) => m[0] === c);
  const tolOf = (c) => (TOLS.find((t) => t[0] === c) || [0, 20])[1];
  const tcrOf = (c) => (TCRS.find((t) => t[0] === c) || [0, 100])[1];
  const colorForTol = (p) => (TOLS.find((t) => t[1] === p) || ['None'])[0];
  const colorForTcr = (p) => (TCRS.find((t) => t[1] === p) || ['Brown'])[0];
  const dig = (c) => DIGITS.indexOf(c);

  /** Compute everything for the current colour selection. */
  function calc() {
    const n = S.n, c = S.sel[n], nd = n === 4 ? 2 : 3;
    const digits = c.slice(0, nd).map(dig), m = mult(c[nd]), tol = tolOf(c[nd + 1]);
    const base = digits.reduce((s, d) => s * 10 + d, 0), ohm = base * m[1];
    const tcr = n === 6 ? tcrOf(c[5]) : null;
    return { base, ohm, tol, tcr, min: ohm * (1 - tol / 100), max: ohm * (1 + tol / 100), drift: tcr == null ? null : (ohm * tcr) / 1e6, m, nd, c };
  }

  /** Find the bands that give `v` ohms with `nd` significant digits (exact only). */
  function bandsFor(v, nd, tol, tcr) {
    if (!(v > 0)) return null;
    let e = Math.floor(Math.log10(v) + 1e-12), exp = e - (nd - 1);
    let sig = Math.round(v / Math.pow(10, exp));
    if (sig >= Math.pow(10, nd)) { sig = Math.round(sig / 10); exp += 1; }
    const exact = Math.abs(sig * Math.pow(10, exp) - v) < v * 1e-9;
    if (exp < -2 || exp > 9) return null;
    const ds = String(sig).padStart(nd, '0').split('').map((d) => DIGITS[+d]);
    const mc = MULTS.find((m) => Math.abs(m[1] - Math.pow(10, exp)) < 1e-12);
    if (!mc || ds[0] === 'Black') return exact ? null : null;
    const out = [...ds, mc[0], colorForTol(tol)];
    if (nd === 3) { /* 5/6 band */ }
    return { colors: out, sig, exp, exact, value: sig * Math.pow(10, exp) };
  }
  /** Nearest E24 value (for 4-band auto-snap). */
  function snapE24(v) {
    const e = Math.floor(Math.log10(v)); let best = null, bd = Infinity;
    for (let k = e - 1; k <= e + 1; k++) E24.forEach((m) => { const c = m * Math.pow(10, k), d = Math.abs(Math.log(c / v)); if (d < bd) { bd = d; best = c; } });
    return best;
  }

  /* ---------- SVG resistor (matches Frame.pdf: pinched body, metallic leads, dashed focus box) ---------- */
  /* x centres of each band (svg px, 660 wide) measured from the frames */
  const BAND_X = { 4: [184, 263, 337, 486], 5: [171, 245, 306, 371, 489], 6: [162, 230, 284, 336, 392, 491] };
  const BAND_W = { 4: [28, 22, 24, 24], 5: [26, 22, 22, 24, 24], 6: [22, 20, 20, 20, 20, 24] };
  /** labels under the bands in Color → Value mode */
  function bandLabels(n, c) {
    const nd = n === 4 ? 2 : 3, m = mult(c[nd]), t = tolOf(c[nd + 1]);
    const head = n === 4 ? ['Band 1', 'Band 2', 'Multiplier', 'Tolerance'] : n === 5 ? ['Band 1', 'Band 2', 'Band 3', 'Multiplier', 'Tolerance'] : ['1st', '2nd', '3rd', 'Mult', 'Tol', 'TCR'];
    const sub = c.map((col, i) => (i < nd ? `${col} (${dig(col)})` : i === nd ? `${col} (×${m[1] >= 1e3 ? fmtNum(m[1] / (m[1] >= 1e6 ? 1e6 : 1e3)) + (m[1] >= 1e6 ? 'M' : 'k') : m[1]})` : i === nd + 1 ? `${col} (±${t}%)` : `${col}`));
    if (n === 6) { sub[0] = c[0]; sub[1] = c[1]; sub[2] = c[2]; sub[3] = c[3]; sub[4] = c[4]; sub[5] = tcrOf(c[5]) + ' ppm'; }
    return { head, sub };
  }
  /**
   * @param labels 'bands' (two-line, with focus) | 'colors' (colour names only) | null
   */
  function resistorSVG(colors, n, onBand, focus, labels) {
    const blue = n !== 4, ns = 'http://www.w3.org/2000/svg';
    const el = (t, a) => { const e = document.createElementNS(ns, t); Object.entries(a || {}).forEach(([k, v]) => e.setAttribute(k, v)); return e; };
    const svg = el('svg', { viewBox: '0 0 660 192', class: 'res-svg', role: 'img', 'aria-label': `${n}-band resistor: ${colors.join(', ')}` });
    const uid = 'rg' + Math.random().toString(36).slice(2, 7);
    const defs = el('defs');
    const body = el('linearGradient', { id: uid + 'b', x1: 0, y1: 0, x2: 0, y2: 1 });
    (blue ? [['0', '#6aa3ea'], ['.45', '#3f7bd0'], ['1', '#2a5aa8']] : [['0', '#f3e4bd'], ['.5', '#e9d3a2'], ['1', '#cdb27a']]).forEach(([o, c]) => body.append(el('stop', { offset: o, 'stop-color': c })));
    const lead = el('linearGradient', { id: uid + 'l', x1: 0, y1: 0, x2: 0, y2: 1 });
    [['0', '#dfe2ea'], ['.5', '#9aa0b0'], ['1', '#c4c8d4']].forEach(([o, c]) => lead.append(el('stop', { offset: o, 'stop-color': c })));
    const clip = el('clipPath', { id: uid + 'c' });
    const path = 'M146 24H196C220 24 228 36 262 36H410C440 36 446 24 470 24H514Q540 24 540 50V122Q540 148 514 148H470C446 148 440 136 410 136H262C228 136 220 148 196 148H146Q120 148 120 122V50Q120 24 146 24Z';
    clip.append(el('path', { d: path }));
    defs.append(body, lead, clip); svg.append(defs);
    svg.append(el('rect', { x: 0, y: 79, width: 660, height: 12, rx: 6, fill: `url(#${uid}l)` }));            // leads
    svg.append(el('path', { d: path, fill: `url(#${uid}b)`, stroke: blue ? '#2a5aa8' : '#cdb27a', 'stroke-width': 1 }));
    const X = BAND_X[n], W = BAND_W[n];
    colors.forEach((c, i) => {
      const g = el('g', { class: 'band' + (i === focus ? ' on' : ''), tabindex: onBand ? 0 : -1, role: 'button', 'aria-label': `Band ${i + 1}: ${c}` });
      g.append(el('rect', { x: X[i] - W[i] / 2, y: 20, width: W[i], height: 132, fill: HEX[c] || '#ccc', 'clip-path': `url(#${uid}c)`, stroke: c === 'White' ? 'rgba(0,0,0,.25)' : 'none' }));
      g.append(el('rect', { x: X[i] - 18, y: 10, width: 36, height: 150, fill: 'transparent' }));
      if (i === focus && labels === 'bands') g.append(el('rect', { x: X[i] - W[i] / 2 - 4, y: 17, width: W[i] + 8, height: 134, rx: 3, fill: 'none', stroke: '#000455', 'stroke-width': 2, 'stroke-dasharray': '5 3' }));
      if (onBand) { g.addEventListener('click', () => onBand(i)); g.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onBand(i); } }); }
      svg.append(g);
    });
    svg.append(el('path', { d: 'M150 36H510', stroke: 'rgba(255,255,255,.35)', 'stroke-width': 5, 'stroke-linecap': 'round', fill: 'none', 'pointer-events': 'none', 'clip-path': `url(#${uid}c)` }));
    const text = (x, y, str, bold) => { const t = el('text', { x, y, 'text-anchor': 'middle', 'font-size': 11, 'font-weight': bold ? 700 : 500, fill: bold ? '#000' : '#6b6f94', 'font-family': 'Inter, system-ui, sans-serif' }); t.textContent = str; svg.append(t); };
    if (labels === 'bands') { const L = bandLabels(n, colors); colors.forEach((c, i) => { text(X[i], 168, L.head[i], true); text(X[i], 184, L.sub[i], false); }); }
    if (labels === 'colors') colors.forEach((c, i) => text(X[i], 178, c, true));
    return svg;
  }

  /* ---------- shared top bar: menu button, 4/5/6-Band segment, direction pill ---------- */
  function topBar() {
    const seg = h('div', { class: 'r-seg', role: 'tablist' }, [4, 5, 6].map((n) => h('button', { type: 'button', role: 'tab', class: S.n === n ? 'on' : '', 'aria-selected': S.n === n, onclick: () => { S.n = n; S.focus = 0; render(); PX.app.changed(); } }, `${n}-Band`)));
    const dir = h('div', { class: 'r-dir' }, [['c2v', 'Color → Value'], ['v2c', 'Value → Color']].map(([id, l]) => h('button', { type: 'button', class: S.mode === id ? 'on' : '', onclick: () => { S.mode = id; render(); PX.app.changed(); } }, l)));
    return h('div', { class: 'r-top' }, h('button', { class: 'r-menu', type: 'button', 'aria-label': 'Open menu', html: PX.icon('panel', 40), onclick: () => PX.app.openMenu() }), h('div', { class: 'r-top-r' }, seg, dir));
  }
  const wrapView = (...kids) => h('div', { class: 'r-page' }, ...kids);
  const swatch = (c, cls) => h('i', { class: 'swc ' + (cls || '') + (c === 'None' ? ' none' : '') + (c === 'White' ? ' white' : ''), style: { background: HEX[c] } });
  const rangeTxt = (r) => `${fmtOhm(r.min)} – ${fmtOhm(r.max)}`;

  /* ======================= Color → Value ======================= */
  function viewC2V() {
    const r = calc(), n = S.n, c = S.sel[n];
    const titles = { 4: 'INTERACTIVE RESISTOR PREVIEW (CLICK ANY BAND TO FOCUS)', 5: 'INTERACTIVE 5-BAND RESISTOR PREVIEW (CLICK ANY BAND TO FOCUS)', 6: 'INTERACTIVE 6-BAND RESISTOR PREVIEW (CLICK ANY BAND TO FOCUS)' };
    const pct = (x) => (x > 0 ? '+' : '') + x;
    const mm = [h('div', { class: 'mm' }, h('span', null, `${n === 6 ? 'MIN' : 'MINIMUM'} (-${r.tol}%)`), h('b', null, fmtOhm(r.min))),
      h('div', { class: 'mm' }, h('span', null, `${n === 6 ? 'MAX' : 'MAXIMUM'} (${pct(r.tol)}%)`), h('b', null, fmtOhm(r.max)))];
    if (n === 6) mm.push(h('div', { class: 'mm' }, h('span', null, 'TEMP COEFF'), h('b', null, `${r.tcr} ppm/K`)));
    const foot = n === 4 ? [' • Tip: Keep Tolerance band on right'] : n === 5 ? [' • Standard E96 Precision Series'] : [` • Thermal drift: ±${fmtNum(r.drift, 4)} Ω/°C`];
    const card = h('div', { class: 'r-card r-hero' },
      h('div', { class: 'r-prevbox' }, h('div', { class: 'r-lab' }, titles[n]), resistorSVG(c, n, (i) => { S.focus = i; renderCols(); markFocus(); }, S.focus, 'bands')),
      h('div', { class: 'r-out' },
        h('div', { class: 'r-lab' }, n === 6 ? 'CALCULATED RESISTANCE & TCR' : 'CALCULATED RESISTANCE'),
        h('div', { class: 'r-big-row' }, h('div', { class: 'r-big' }, fmtOhm(r.ohm)), h('span', { class: 'r-badge' }, `± ${r.tol}%`),
          h('button', { class: 'r-copy', type: 'button', onclick: () => PX.copy(`${fmtOhm(r.ohm)} ±${r.tol}%`).then(() => PX.toast('Copied')) }, 'Copy')),
        h('div', { class: 'r-mmrow n' + mm.length }, mm),
        h('div', { class: 'r-exact' }, 'Exact: ', h('b', null, fmtExact(r.ohm)), foot[0])));
    const head = h('div', { class: 'r-selhead' }, h('h3', null, 'Select Band Colors'),
      h('button', { class: 'r-reset', type: 'button', onclick: () => { S.sel[n] = DEF[n].slice(); S.focus = 0; render(); PX.app.changed(); }, html: PX.icon('reset', 14) + ` Reset to Default (${n === 4 ? '4.7 kΩ' : '10.5 kΩ'})` }));
    view.append(wrapView(card, head, h('div', { class: 'r-cols c' + n, id: 'r-cols' })));
    renderCols();
  }
  const bandSpec = (n) => {
    const nd = n === 4 ? 2 : 3, t = [], ord = ['1st', '2nd', '3rd'];
    for (let i = 0; i < nd; i++) t.push({ title: `Band ${i + 1} • ${ord[i]} Digit`, rows: DIGITS.map((c, d) => [c, String(d)]).filter(([, d]) => !(i === 0 && d === '0')), fmt: (c) => String(dig(c)) });
    t.push({ title: `Band ${nd + 1} • Multiplier`, rows: MULTS.map((m) => [m[0], m[2].replace('×', '×').replace(/(\d)(?=[kMG]?Ω)/, '$1 ').replace(/(\d)([kMG]Ω)/, '$1 $2')]), fmt: (c) => mult(c)[2].replace('Ω', '') });
    t.push({ title: `Band ${nd + 2} • Tolerance`, rows: TOLS.map((x) => [x[0], '±' + x[1] + '%']), fmt: (c) => '±' + tolOf(c) + '%' });
    if (n === 6) t.push({ title: 'Band 6 • TCR', rows: TCRS.map((x) => [x[0], x[1] + ' ppm']), fmt: (c) => String(tcrOf(c)) });
    return t;
  };
  function renderCols() {
    const box = $('#r-cols'); if (!box) return;
    const n = S.n, c = S.sel[n]; box.innerHTML = '';
    bandSpec(n).forEach((b, i) => {
      const on = S.focus === i, rh = clamp(30, Math.floor((455 - 5 * (b.rows.length - 1)) / b.rows.length), 44);
      const col = h('div', { class: 'r-col' + (on ? ' on' : ''), 'data-i': i, onclick: () => { S.focus = i; markFocus(); } },
        h('div', { class: 'r-col-h' }, h('span', { class: 'bn' }, b.title), h('b', null, b.fmt(c[i]))),
        h('div', { class: 'r-rows' }, b.rows.map(([name, val]) => {
          const sel = c[i] === name, gold = sel && (name === 'Yellow' || name === 'Gold');
          return h('button', { type: 'button', class: 'r-row' + (sel ? ' sel' : '') + (gold ? ' gold' : ''), style: { height: rh + 'px' }, onclick: (e) => { e.stopPropagation(); c[i] = name; S.focus = i; render(); PX.app.changed(); } },
            swatch(name), h('span', { class: 'nm' }, name), h('span', { class: 'vl' }, val));
        })));
      box.append(col);
    });
  }
  const clamp = PX.clamp;
  function markFocus() {
    $$('.r-col', root).forEach((e) => e.classList.toggle('on', +e.dataset.i === S.focus));
    const col = $(`.r-col[data-i="${S.focus}"]`, root); if (col && col.scrollIntoView) col.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'smooth' });
    const s = $('.r-prevbox svg', root); if (s) { const ns = resistorSVG(S.sel[S.n], S.n, (i) => { S.focus = i; renderCols(); markFocus(); }, S.focus, 'bands'); s.replaceWith(ns); }
    // header colours follow the focused column
    $$('.r-col-h b', root).forEach((e, i) => { e.dataset.v = i === S.focus ? 'on' : ''; });
  }

  /* ======================= Value → Color (Frame-3/4/5) ======================= */
  const UNIT_LABEL = { 'Ω': 'Ω (Ohms)', 'kΩ': 'kΩ (Kilo)', 'MΩ': 'MΩ (Mega)', 'GΩ': 'GΩ (Giga)' };
  const TOL_COL = { 1: 'Brown', 2: 'Red', 5: 'Gold', 10: 'Silver', 0.5: 'Green', 0.25: 'Blue', 0.1: 'Violet', 20: 'None', 0.05: 'Grey' };
  const TCR_COL = { 250: 'Black', 100: 'Brown', 50: 'Red', 25: 'Yellow', 15: 'Orange', 10: 'Blue' };
  function viewV2C() {
    const n = S.n, nd = n === 4 ? 2 : 3;
    const input = h('input', { id: 'r-val', class: 'r-input', type: 'text', inputmode: 'decimal', value: S.input, 'aria-label': 'Resistance value', autocomplete: 'off' });
    input.addEventListener('input', () => { S.input = input.value.replace(',', '.'); refreshRight(); PX.app.changed(); });
    const unit = h('select', { class: 'r-unit', 'aria-label': 'Unit', onchange: (e) => { S.unit = e.target.value; render(); PX.app.changed(); } }, Object.keys(UNITS).map((u) => h('option', { value: u, selected: u === S.unit }, u)));
    const chip = (label, on, fn, cls, dot) => h('button', { type: 'button', class: 'rc ' + (cls || '') + (on ? ' on' : ''), onclick: fn }, dot ? h('i', { class: 'dot', style: { background: HEX[dot] || '#e8d5a5' } }) : null, label);
    const left = h('div', { class: 'r-card r-left' },
      h('div', { class: 'r-eyebrow' }, 'STEP 1 • ENTER RESISTANCE VALUE'), h('h4', null, 'Target Resistance'),
      h('div', { class: 'r-inrow' }, input, h('div', { class: 'r-unitwrap' }, unit, h('span', { class: 'r-caret', html: PX.icon('caret', 14) }))),
      h('div', { class: 'r-units' }, Object.keys(UNITS).map((u) => chip(UNIT_LABEL[u], S.unit === u, () => { S.unit = u; render(); PX.app.changed(); }, 'u'))),
      h('hr'),
      h('div', { class: 'r-eyebrow' }, 'STEP 2 • SELECT TOLERANCE'), h('h4', null, n === 4 ? 'Tolerance Rating' : 'Precision Tolerance Rating'),
      h('div', { class: 'r-tols' }, TOL_CHIPS[n].map((t) => chip('±' + t + '%', S.tol === t, () => { S.tol = t; render(); PX.app.changed(); }, 't', TOL_COL[t]))));
    if (n === 6) {
      left.append(h('hr'), h('div', { class: 'r-eyebrow' }, 'STEP 3 • TEMPERATURE COEFFICIENT (TCR)'), h('h4', null, 'Thermal Stability (ppm/K)'),
        h('div', { class: 'r-tcrs' }, TCR_CHIPS.map((t) => chip(t + ' ppm/K', S.tcr === t, () => { S.tcr = t; render(); PX.app.changed(); }, 't', TCR_COL[t]))),
        h('div', { class: 'r-tipcard drift', id: 'r-drift' }));
    } else {
      const pre = n === 4 ? E12.map(([v]) => v) : E96;
      left.append(h('hr'), h('div', { class: 'r-eyebrow' }, n === 4 ? 'QUICK LAB PRESETS (E12 STANDARD VALUES)' : 'PRECISION PRESETS (E96 1% STANDARD VALUES)'),
        h('p', { class: 'r-p' }, n === 4 ? 'Click a common resistor value to preview its color code instantly:' : 'Click a standard 3-digit precision value to preview its 5-band code:'),
        h('div', { class: 'r-presets' }, pre.map((v) => { const u = v >= 1e6 ? 'MΩ' : v >= 1e3 ? 'kΩ' : 'Ω'; const txt = fmtNum(v / UNITS[u], 4) + ' ' + u; const on = Math.abs(parseFloat(S.input) * UNITS[S.unit] - v) < 1e-6;
          return chip(txt, on, () => { S.unit = u; S.input = fmtNum(v / UNITS[u], 4); render(); PX.app.changed(); }, 'p'); })),
        n === 4 ? h('div', { class: 'r-tipcard' }, h('b', null, 'Auto-Snap & Precision Tip'), h('p', null, '4-band resistors support 2 significant digits. If you enter a 3-digit value like ', h('b', null, '4.75 kΩ'), ', we will suggest the closest standard E24 value or switch you to ', h('b', null, '5-Band mode'), '.'))
          : h('div', { class: 'r-tipcard' }, h('b', null, '5-Band Precision Encoding'), h('p', null, '5-band metal-film resistors encode ', h('b', null, '3 significant digits'), ' plus a multiplier and tolerance band, allowing exact representation of E48, E96, and E192 precision values.')));
    }
    const right = h('div', { class: 'r-card r-right', id: 'r-right' });
    view.append(wrapView(h('div', { class: 'r-v2c' }, left, right)));
    refreshRight();
    return;

    function refreshRight() {
      const v = parseFloat(S.input) * UNITS[S.unit], box = $('#r-right'); box.innerHTML = '';
      if (!(v > 0) || !isFinite(v)) { box.append(h('div', { class: 'r-empty' }, 'Enter a resistance above zero to see its colour bands.')); return; }
      let b = bandsFor(v, nd, S.tol), note = null, use = v;
      if (!b || !b.exact) {
        if (n === 4) {                                                       // auto-snap to E24, suggest 5-band
          use = snapE24(v); b = bandsFor(use, 2, S.tol);
          const b5 = bandsFor(v, 3, S.tol);
          note = h('div', { class: 'r-note' }, `${fmtOhm(v, 4)} needs 3 digits. Snapped to ${fmtOhm(use, 4)} (E24). `, b5 && b5.exact ? h('button', { type: 'button', class: 'r-link', onclick: () => { S.n = 5; render(); PX.app.changed(); } }, 'Switch to 5-band for the exact value') : null);
        } else { b = bandsFor(v, nd, S.tol, S.tcr); if (b) { use = b.value; note = h('div', { class: 'r-note' }, `Rounded to ${fmtOhm(use, 4)} (3 significant digits).`); } }
      }
      if (!b) { box.append(h('div', { class: 'r-empty' }, 'That value is outside the colour-code range (0.01 Ω to 999 GΩ).')); return; }
      const colors = b.colors.slice(); if (n === 6) colors.push(colorForTcr(S.tcr));
      const tcrTxt = n === 6 ? ` (${S.tcr} ppm/K)` : '';
      const lo = use * (1 - S.tol / 100), hi = use * (1 + S.tol / 100), cc = nd;
      const exp = Math.round(Math.log10(mult(b.colors[cc])[1]));
      const sup = (e) => String(e).replace('-', '⁻').replace(/\d/g, (d) => '⁰¹²³⁴⁵⁶⁷⁸⁹'[d]);
      const titles = ['1st Significant Digit', '2nd Significant Digit', '3rd Significant Digit'].slice(0, nd).concat(['Multiplier', 'Tolerance'], n === 6 ? ['Temperature Coefficient (TCR)'] : []);
      const val = (c, i) => (i < cc ? String(dig(c)) : i === cc ? '× ' + fmtNum(mult(c)[1], 2).replace(/\B(?=(\d{3})+(?!\d))/g, '') + ' Ω' : i === cc + 1 ? '± ' + tolOf(c) + '%' : tcrOf(c) + ' ppm/K');
      const sub = (c, i) => (i === cc ? h('small', null, 'Color: ', h('b', null, c), ` (10${sup(exp)})`) : i === cc + 1 ? h('small', null, 'Color: ', h('b', null, c), ` (Range: ${rangeTxt({ min: lo, max: hi })})`) : i === cc + 2 ? h('small', null, 'Color: ', h('b', null, c), ` (Thermal drift: ±${fmtNum((use * S.tcr) / 1e6, 4)} Ω/°C)`) : h('small', null, 'Color: ', h('b', null, c)));
      const calc1 = `(${b.sig}) × ${fmtNum(mult(b.colors[cc])[1], 4)} Ω`;
      box.append(
        h('div', { class: 'r-right-h' }, h('div', null, h('div', { class: 'r-eyebrow' }, `GENERATED ${n === 4 ? '' : n + '-BAND '}COLOR CODE OUTPUT`), h('h3', null, `${fmtOhm(use, 4)} ±${S.tol}%${n === 6 ? tcrTxt : ' Resistor'}`)),
          h('button', { class: 'r-copyseq', type: 'button', onclick: () => PX.copy(colors.join(' – ')).then(() => PX.toast('Color sequence copied')) }, 'Copy Color Sequence')),
        note || '', h('div', { class: 'r-prev big' }, resistorSVG(colors, n, null, -1, 'colors')),
        h('div', { class: 'r-eyebrow bd' }, 'BAND-BY-BAND BREAKDOWN (READ LEFT TO RIGHT)'),
        h('div', { class: 'r-bd' }, colors.map((c, i) => h('div', { class: 'r-bd-row' + (n === 6 && i === 5 ? ' hi' : '') }, swatch(c, 'big'),
          h('div', { class: 'bt' }, h('b', null, `Band ${i + 1} — ${titles[i]}`), sub(c, i)), h('span', { class: 'bv' }, val(c, i))))),
        h('div', { class: 'r-check' }, h('b', null, n === 6 ? 'Summary:' : 'Calculation Check:'), h('span', null, n === 6 ? `${calc1} = ${fmtOhm(use, 4)} | ±${S.tol}% | ${S.tcr} ppm/K` : `${calc1.replace(/^\(\d+\)/, '(' + b.sig + ')')} = ${fmtExact(use).replace(' Ω', '')} Ω = ${fmtOhm(use, 4)} (±${S.tol}%)`)));
      const dr = $('#r-drift');
      if (dr) { const d = (use * S.tcr) / 1e6; dr.innerHTML = ''; dr.append(h('b', null, 'Thermal Drift Summary'), h('p', null, 'At ', h('b', null, `${S.tcr} ppm/K`), ', a ', h('b', null, fmtOhm(use, 4)), ' resistor shifts by:'),
        h('div', { class: 'r-two' }, h('div', null, `±${fmtNum(d, 4)} Ω / °C`), h('div', null, `±${fmtNum(d * 50, 4)} Ω (Δ50°C)`)), h('p', { class: 'r-sm' }, 'Used in precision instrumentation, ADCs & medical sensors.')); }
    }
  }

  /* ---------- render ---------- */
  function render() {
    view.innerHTML = '';
    view.append(topBar());
    S.mode === 'c2v' ? viewC2V() : viewV2C();
  }

  /* ---------- public ---------- */
  R.init = function () { root = $('#ws-resistor'); view = root; render(); };
  R.resize = () => {}; R.show = () => {};
  R.serialize = () => JSON.parse(JSON.stringify(S));
  R.load = (d) => { if (!d) return; Object.assign(S, d); if (!S.sel) S.sel = { 4: DEF[4].slice(), 5: DEF[5].slice(), 6: DEF[6].slice() }; render(); };
  /** Render the preview resistor to a PNG. */
  R.exportPNG = () => new Promise((res) => {
    const colors = S.mode === 'c2v' ? S.sel[S.n] : (() => { const b = bandsFor(parseFloat(S.input) * UNITS[S.unit], S.n === 4 ? 2 : 3, S.tol); return b ? b.colors.concat(S.n === 6 ? [colorForTcr(S.tcr)] : []) : S.sel[S.n]; })();
    const svg = resistorSVG(colors, S.n, null, -1, 'colors'); svg.setAttribute('xmlns', 'http://www.w3.org/2000/svg'); svg.setAttribute('width', 1040); svg.setAttribute('height', 300);
    const img = new Image(), url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(svg)], { type: 'image/svg+xml' }));
    img.onload = () => { const c = document.createElement('canvas'); c.width = 1040; c.height = 300; const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, 1040, 300); g.drawImage(img, 0, 0, 1040, 300); URL.revokeObjectURL(url); c.toBlob(res, 'image/png'); };
    img.onerror = () => res(null); img.src = url;
  });
})();
