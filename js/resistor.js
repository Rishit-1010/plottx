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
  const HEX = { Black: '#111111', Brown: '#7B3F14', Red: '#E02020', Orange: '#F57C00', Yellow: '#F9D71C', Green: '#2E9E4B', Blue: '#1E63D6', Violet: '#8E3FC4', Grey: '#8A8A8A', White: '#FFFFFF', Gold: '#D4AF37', Silver: '#C0C0C0', None: '#E9E4D8' };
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

  /* ---------- SVG resistor ---------- */
  function resistorSVG(colors, n, onBand, focus) {
    const body = n === 4 ? ['#E6D2A0', '#C9AE6E'] : ['#8EC1E6', '#4F8FBF'];
    const ns = 'http://www.w3.org/2000/svg';
    const el = (t, a) => { const e = document.createElementNS(ns, t); Object.entries(a || {}).forEach(([k, v]) => e.setAttribute(k, v)); return e; };
    const svg = el('svg', { viewBox: '0 0 520 150', class: 'res-svg', role: 'img', 'aria-label': `${n}-band resistor: ${colors.join(', ')}` });
    const id = 'rg' + n + Math.random().toString(36).slice(2, 6);
    const defs = el('defs'); const lg = el('linearGradient', { id, x1: 0, y1: 0, x2: 0, y2: 1 });
    [['0', body[0]], ['0.5', body[0]], ['1', body[1]]].forEach(([o, c]) => lg.append(el('stop', { offset: o, 'stop-color': c })));
    defs.append(lg); svg.append(defs);
    svg.append(el('rect', { x: 0, y: 72, width: 520, height: 6, rx: 3, fill: '#9AA0B4' }));                 // leads
    svg.append(el('path', { d: 'M110 28 Q96 28 96 48 L96 102 Q96 122 110 122 L410 122 Q424 122 424 102 L424 48 Q424 28 410 28 Z', fill: 'none' }));
    svg.append(el('rect', { x: 92, y: 40, width: 336, height: 70, rx: 22, fill: `url(#${id})`, stroke: 'rgba(0,0,0,.18)', 'stroke-width': 1.5 }));
    svg.append(el('rect', { x: 92, y: 36, width: 44, height: 78, rx: 18, fill: `url(#${id})`, stroke: 'rgba(0,0,0,.18)', 'stroke-width': 1.5 }));
    svg.append(el('rect', { x: 384, y: 36, width: 44, height: 78, rx: 18, fill: `url(#${id})`, stroke: 'rgba(0,0,0,.18)', 'stroke-width': 1.5 }));
    svg.append(el('rect', { x: 120, y: 40, width: 280, height: 70, fill: `url(#${id})` }));
    // band x positions: values then a gap then tolerance (and TCR)
    const X = { 4: [150, 195, 240, 335], 5: [145, 185, 225, 265, 345], 6: [140, 175, 210, 245, 300, 350] }[n];
    colors.forEach((c, i) => {
      const g = el('g', { class: 'band' + (i === focus ? ' on' : ''), tabindex: 0, role: 'button', 'aria-label': `Band ${i + 1}: ${c}` });
      g.append(el('rect', { x: X[i] - 3, y: 40, width: 22, height: 70, fill: HEX[c] || '#ccc', stroke: c === 'White' ? '#bbb' : 'rgba(0,0,0,.25)', 'stroke-width': 1 }));
      g.append(el('rect', { x: X[i] - 6, y: 32, width: 28, height: 86, fill: 'transparent' }));
      if (i === focus) g.append(el('rect', { x: X[i] - 6, y: 34, width: 28, height: 82, rx: 4, fill: 'none', stroke: '#000455', 'stroke-width': 2.5, 'stroke-dasharray': '4 3' }));
      g.addEventListener('click', () => onBand && onBand(i));
      g.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onBand && onBand(i); } });
      svg.append(g);
    });
    svg.append(el('path', { d: 'M104 52 Q104 44 120 44 L400 44', stroke: 'rgba(255,255,255,.45)', 'stroke-width': 4, fill: 'none', 'stroke-linecap': 'round', 'pointer-events': 'none' }));
    return svg;
  }

  /* ---------- shared top bar ---------- */
  function topBar() {
    const seg = h('div', { class: 'r-seg', role: 'tablist' }, [4, 5, 6].map((n) => h('button', { type: 'button', role: 'tab', class: S.n === n ? 'on' : '', 'aria-selected': S.n === n, onclick: () => { S.n = n; S.focus = 0; S.tol = n === 5 && S.tol === 5 ? S.tol : S.tol; render(); PX.app.changed(); } }, `${n}-Band`)));
    const dir = h('div', { class: 'r-dir' }, [['c2v', 'Color → Value'], ['v2c', 'Value → Color']].map(([id, l]) => h('button', { type: 'button', class: S.mode === id ? 'on' : '', onclick: () => { S.mode = id; render(); PX.app.changed(); } }, l)));
    return h('div', { class: 'r-top' }, h('button', { class: 'r-menu', type: 'button', 'aria-label': 'Open menu', html: PX.icon('panel', 20), onclick: () => PX.app.openMenu() }), seg, dir);
  }

  /* ======================= Color → Value ======================= */
  function viewC2V() {
    const r = calc(), n = S.n, c = S.sel[n];
    const wrap = h('div', { class: 'r-body' });
    const prev = h('div', { class: 'r-card r-prev' }, resistorSVG(c, n, (i) => { S.focus = i; renderCols(); markFocus(); }, S.focus));
    const out = h('div', { class: 'r-card r-out' },
      h('div', { class: 'r-lab' }, 'CALCULATED RESISTANCE'),
      h('div', { class: 'r-big-row' }, h('div', { class: 'r-big' }, fmtOhm(r.ohm)), h('span', { class: 'r-badge' }, `± ${r.tol}%`),
        h('button', { class: 'r-copy', type: 'button', onclick: () => PX.copy(`${fmtOhm(r.ohm)} ±${r.tol}%`).then(() => PX.toast('Copied')) , html: PX.icon('copy', 14) + ' Copy' })),
      h('div', { class: 'r-mm' }, h('div', null, h('span', null, 'MIN'), h('b', null, fmtOhm(r.min))), h('div', null, h('span', null, 'MAX'), h('b', null, fmtOhm(r.max))),
        n === 6 ? h('div', { class: 'tc' }, h('span', null, 'TEMP COEFF'), h('b', null, `${r.tcr} ppm/K`)) : null),
      h('div', { class: 'r-exact' }, h('span', null, 'Exact: '), fmtExact(r.ohm), n === 6 ? h('span', { class: 'r-drift' }, `  ·  Drift ±${fmtNum(r.drift, 4)} Ω/°C`) : null),
      h('div', { class: 'r-tip' }, n === 4 ? 'Tip: Keep Tolerance band on right' : n === 5 ? 'Standard E96 Precision Series' : 'Precision with temperature coefficient (last band)'));
    wrap.append(h('div', { class: 'r-hero' }, prev, out));
    wrap.append(h('div', { class: 'r-selhead' }, h('h3', null, 'Select Band Colors'),
      h('button', { class: 'r-reset', type: 'button', onclick: () => { S.sel[n] = DEF[n].slice(); S.focus = 0; render(); PX.app.changed(); }, html: PX.icon('reset', 14) + ` Reset to Default (${n === 4 ? '4.7 kΩ' : '10.5 kΩ'})` })));
    wrap.append(h('div', { class: 'r-cols', id: 'r-cols' }));
    view.append(wrap);
    renderCols();
  }
  const bandSpec = (n) => {
    const nd = n === 4 ? 2 : 3, t = [];
    for (let i = 0; i < nd; i++) t.push({ title: `Band ${i + 1}`, sub: 'Digit', rows: DIGITS.map((c, d) => [c, String(d)]).filter(([, d]) => !(i === 0 && d === '0')), fmt: (c) => String(dig(c)) });
    t.push({ title: `Band ${nd + 1}`, sub: 'Multiplier', rows: MULTS.map((m) => [m[0], m[2]]), fmt: (c) => mult(c)[2] });
    t.push({ title: `Band ${nd + 2}`, sub: 'Tolerance', rows: TOLS.map((x) => [x[0], '±' + x[1] + '%']), fmt: (c) => '±' + tolOf(c) + '%' });
    if (n === 6) t.push({ title: 'Band 6', sub: 'Temp Coeff', rows: TCRS.map((x) => [x[0], x[1] + ' ppm']), fmt: (c) => tcrOf(c) + ' ppm' });
    return t;
  };
  function renderCols() {
    const box = $('#r-cols'); if (!box) return;
    const n = S.n, c = S.sel[n]; box.innerHTML = ''; box.className = 'r-cols c' + n;
    bandSpec(n).forEach((b, i) => {
      const col = h('div', { class: 'r-col' + (S.focus === i ? ' on' : ''), 'data-i': i, onclick: () => { S.focus = i; markFocus(); } },
        h('div', { class: 'r-col-h' }, h('span', { class: 'bn' }, b.title), h('b', null, b.fmt(c[i])), h('span', { class: 'bs' }, b.sub)),
        h('div', { class: 'r-rows' }, b.rows.map(([name, val]) => h('button', { type: 'button', class: 'r-row' + (c[i] === name ? ' sel' : ''), onclick: (e) => { e.stopPropagation(); c[i] = name; S.focus = i; render(); PX.app.changed(); } }, h('i', { class: 'sw', style: { background: HEX[name], borderColor: name === 'White' ? '#bbb' : 'transparent' } }), h('span', { class: 'nm' }, name), h('span', { class: 'vl' }, val)))));
      box.append(col);
    });
  }
  function markFocus() {
    $$('.r-col', root).forEach((e) => e.classList.toggle('on', +e.dataset.i === S.focus));
    const col = $(`.r-col[data-i="${S.focus}"]`, root); if (col && col.scrollIntoView) col.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'smooth' });
    const s = $('.r-prev svg', root); if (s) { const ns = resistorSVG(S.sel[S.n], S.n, (i) => { S.focus = i; markFocus(); }, S.focus); s.replaceWith(ns); }
  }

  /* ======================= Value → Color ======================= */
  function viewV2C() {
    const n = S.n, nd = n === 4 ? 2 : 3, mul = UNITS[S.unit];
    const raw = parseFloat(S.input), ohm = raw * mul;
    const wrap = h('div', { class: 'r-body r-v2c' });

    /* ---- left: inputs ---- */
    const input = h('input', { id: 'r-val', class: 'r-input', type: 'text', inputmode: 'decimal', value: S.input, 'aria-label': 'Resistance value', autocomplete: 'off' });
    input.addEventListener('input', () => { S.input = input.value.replace(',', '.'); refreshRight(); PX.app.changed(); });
    const unit = h('select', { class: 'r-unit', 'aria-label': 'Unit', onchange: (e) => { S.unit = e.target.value; render(); PX.app.changed(); } }, Object.keys(UNITS).map((u) => h('option', { value: u, selected: u === S.unit }, u)));
    const left = h('div', { class: 'r-card r-left' },
      h('div', { class: 'r-step' }, h('span', { class: 'sn' }, '1'), 'Enter resistance value'),
      h('div', { class: 'r-inrow' }, input, unit),
      h('div', { class: 'chips' }, Object.keys(UNITS).map((u) => h('button', { type: 'button', class: 'chip' + (S.unit === u ? ' on' : ''), onclick: () => { S.unit = u; render(); PX.app.changed(); } }, u))),
      h('div', { class: 'r-step' }, h('span', { class: 'sn' }, '2'), 'Select tolerance'),
      h('div', { class: 'chips tol' }, TOL_CHIPS[n].map((t) => h('button', { type: 'button', class: 'chip' + (S.tol === t ? ' on' : ''), onclick: () => { S.tol = t; render(); PX.app.changed(); } }, '±' + t + '%'))));
    if (n === 6) {
      left.append(h('div', { class: 'r-step' }, h('span', { class: 'sn' }, '3'), 'Temperature coefficient'),
        h('div', { class: 'chips tcr' }, TCR_CHIPS.map((t) => h('button', { type: 'button', class: 'chip' + (S.tcr === t ? ' on' : ''), onclick: () => { S.tcr = t; render(); PX.app.changed(); } }, t + ' ppm/K'))),
        h('div', { class: 'r-drift-card', id: 'r-drift' }));
    }
    if (n !== 6) {
      const pre = n === 4 ? E12.map(([v]) => v) : E96;
      left.append(h('div', { class: 'r-lab' }, n === 4 ? 'COMMON VALUES (E12)' : 'PRECISION VALUES (E96)'),
        h('div', { class: 'chips presets' }, pre.map((v) => h('button', { type: 'button', class: 'chip', onclick: () => { const u = v >= 1e6 ? 'MΩ' : v >= 1e3 ? 'kΩ' : 'Ω'; S.unit = u; S.input = fmtNum(v / UNITS[u], 4); render(); PX.app.changed(); } }, fmtOhm(v).replace(' ', '')))));
    }
    left.append(h('div', { class: 'r-tipcard' }, h('b', null, 'Tip'), n === 4 ? ' Standard 4-band resistors use 2 digits. Values with 3 digits snap to the nearest E24 value, or use 5-band.' : ' Precision resistors use 3 significant digits plus a multiplier.'));

    /* ---- right: result ---- */
    const right = h('div', { class: 'r-card r-right', id: 'r-right' });
    wrap.append(left, right); view.append(wrap);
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
          note = h('div', { class: 'r-note' }, `${fmtOhm(v, 4)} needs 3 digits. Snapped to ${fmtOhm(use, 4)} (E24). `, b5 && b5.exact ? h('button', { type: 'button', class: 'r-link', onclick: () => { S.n = 5; render(); PX.app.changed(); } }, 'Use 5-band for the exact value') : null);
        } else { b = bandsFor(v, nd, S.tol, S.tcr); if (b) { use = b.value; note = h('div', { class: 'r-note' }, `Rounded to ${fmtOhm(use, 4)} (3 significant digits).`); } }
      }
      if (!b) { box.append(h('div', { class: 'r-empty' }, 'That value is outside the colour-code range (0.01 Ω to 999 GΩ).')); return; }
      const colors = b.colors.slice(); if (n === 6) colors.push(colorForTcr(S.tcr));
      const title = `${fmtOhm(use, 4)} ±${S.tol}% Resistor`;
      const cc = n === 4 ? 2 : 3;
      const names = n === 4 ? ['1st digit', '2nd digit', 'Multiplier', 'Tolerance'] : n === 5 ? ['1st digit', '2nd digit', '3rd digit', 'Multiplier', 'Tolerance'] : ['1st digit', '2nd digit', '3rd digit', 'Multiplier', 'Tolerance', 'Temp. coeff'];
      const val = (c, i) => (i < cc ? String(dig(c)) : i === cc ? mult(c)[2] : i === cc + 1 ? '±' + tolOf(c) + '%' : tcrOf(c) + ' ppm/K');
      box.append(
        h('div', { class: 'r-right-h' }, h('h3', null, title), h('button', { class: 'r-copy', type: 'button', html: PX.icon('copy', 14) + ' Copy Color Sequence', onclick: () => PX.copy(colors.join(' – ')).then(() => PX.toast('Copied')) })),
        note, h('div', { class: 'r-prev big' }, resistorSVG(colors, n, null, -1)),
        h('div', { class: 'r-lab' }, 'BAND-BY-BAND BREAKDOWN'),
        h('div', { class: 'r-bd' }, colors.map((c, i) => h('div', { class: 'r-bd-row' }, h('span', { class: 'bi' }, i + 1), h('i', { class: 'sw', style: { background: HEX[c], borderColor: c === 'White' ? '#bbb' : 'transparent' } }), h('span', { class: 'nm' }, c), h('span', { class: 'rl' }, names[i]), h('b', null, val(c, i))))),
        h('div', { class: 'r-check' }, n === 6 ? `Summary: (${b.sig}) × ${mult(b.colors[cc])[1] >= 1 ? fmtNum(mult(b.colors[cc])[1]) : mult(b.colors[cc])[1]} Ω = ${fmtOhm(use, 4)} | ±${S.tol}% | ${S.tcr} ppm/K` : `Calculation Check: (${b.sig}) × ${fmtNum(mult(b.colors[cc])[1])} Ω = ${fmtExact(use)} = ${fmtOhm(use, 4)} (±${S.tol}%)`));
      const dr = $('#r-drift');
      if (dr) { const d = (use * S.tcr) / 1e6; dr.innerHTML = ''; dr.append(h('div', { class: 'r-lab' }, 'THERMAL DRIFT SUMMARY'), h('div', { class: 'dv' }, `±${fmtNum(d, 4)} Ω/°C`), h('div', { class: 'ds' }, `±${fmtNum(d * 50, 4)} Ω (Δ50°C)`)); }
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
    const svg = resistorSVG(colors, S.n, null, -1); svg.setAttribute('xmlns', 'http://www.w3.org/2000/svg'); svg.setAttribute('width', 1040); svg.setAttribute('height', 300);
    const img = new Image(), url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(svg)], { type: 'image/svg+xml' }));
    img.onload = () => { const c = document.createElement('canvas'); c.width = 1040; c.height = 300; const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, 1040, 300); g.drawImage(img, 0, 0, 1040, 300); URL.revokeObjectURL(url); c.toBlob(res, 'image/png'); };
    img.onerror = () => res(null); img.src = url;
  });
})();
