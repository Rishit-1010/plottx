/* ==========================================================================
   PLOTTX · icons.js
   Inline SVG icon set. UI icons use a 24px grid, geometry-tool icons a 36px grid.
   All icons draw with `currentColor`, so CSS decides the colour (navy by default).
   ========================================================================== */
(function () {
  'use strict';
  const PX = (window.PX = window.PX || {});

  /* tiny builders for the geometry icons */
  const dot = (x, y, r = 2.3) => `<circle cx="${x}" cy="${y}" r="${r}" fill="currentColor" stroke="none"/>`;
  const ln = (a, b, c, d) => `<path d="M${a} ${b}L${c} ${d}"/>`;
  const ring = (x, y, r) => `<circle cx="${x}" cy="${y}" r="${r}"/>`;
  const open = (x, y, r = 2.4) => `<circle cx="${x}" cy="${y}" r="${r}" fill="#fff"/>`;
  const txt = (x, y, s, size = 9) => `<text x="${x}" y="${y}" font-family="Quicksand,sans-serif" font-style="italic" font-weight="600" font-size="${size}" fill="currentColor" stroke="none">${s}</text>`;

  /* ---------- UI icons (24 grid) ---------- */
  const ui = {
    select: '<path d="M5.5 3.5l13 7.6-6 1.7-1.9 6z"/>',
    move: '<path d="M8 12.5V6.4a1.2 1.2 0 012.4 0V11m0-5.8V4.4a1.2 1.2 0 012.4 0V11m0-5.2a1.2 1.2 0 012.4 0V12m0-3.4a1.2 1.2 0 012.4 0v6.3c0 3.6-2.1 6.1-5.6 6.1-2.4 0-3.9-.9-5.3-2.9L4.6 14.3a1.3 1.3 0 012-1.6L8 14.2"/><path d="M10.8 14.5v3M13.2 14.5v3M15.6 14.5v3" stroke-width="1.1"/>',
    pen: '<path d="M12 2.8l5 7.2-2.2 7.4H9.2L7 10z"/><circle cx="12" cy="11.4" r="1.5"/><path d="M12 12.9v4.5M8.2 21h7.6"/>',
    eraser: '<path d="M4.3 14.6L13 5.9a2 2 0 012.8 0l3.9 3.9a2 2 0 010 2.8L11.9 20.4H7.6l-3.3-3.3a2 2 0 010-2.5z"/><path d="M8.2 10.7l5.9 5.9"/>',
    geometry: '<path d="M12 2.8l3.7 6.7H8.3z"/><circle cx="7.6" cy="16.2" r="3.6"/><rect x="13.2" y="12.8" width="7" height="7" rx="1"/>',
    clear: '<path d="M10 3h4l.4 6h-4.8z"/><path d="M9.6 9L5.8 20.6h12.4L14.4 9"/><path d="M9 14.2l1 6.4M12 14.2v6.4M15 14.2l-1 6.4"/>',
    text: '<text x="12" y="19.3" text-anchor="middle" font-family="Georgia,\'Times New Roman\',serif" font-weight="700" font-size="23" fill="currentColor" stroke="none">T</text>',
    more: '<rect x="3.6" y="3.6" width="16.8" height="16.8" rx="3.6"/><circle cx="8" cy="12" r="1.1" fill="currentColor"/><circle cx="12" cy="12" r="1.1" fill="currentColor"/><circle cx="16" cy="12" r="1.1" fill="currentColor"/>',
    undo: '<path d="M8.6 5.8L4.4 10l4.2 4.2"/><path d="M4.6 10h9.6a5.2 5.2 0 010 10.4H9.4"/>',
    redo: '<path d="M15.4 5.8L19.6 10l-4.2 4.2"/><path d="M19.4 10H9.8a5.2 5.2 0 000 10.4h4.8"/>',
    plus: '<path d="M12 4.5v15M4.5 12h15" stroke-width="2.2"/>',
    trash: '<path fill="currentColor" stroke="none" d="M9 3h6l.9 1.6H20V7H4V4.6h4.1z"/><path fill="currentColor" stroke="none" fill-rule="evenodd" d="M5.4 8.4h13.2l-.9 12.2H6.3zM9.3 11v7h1.4v-7zm4 0v7h1.4v-7z"/>',
    chevL: '<path d="M14.5 5.5L8 12l6.5 6.5" stroke-width="1.8"/>',
    chevR: '<path d="M9.5 5.5L16 12l-6.5 6.5" stroke-width="1.8"/>',
    close: '<path d="M7 7l10 10M17 7L7 17" stroke-width="2"/>',
    panel: '<rect x="3.6" y="3.6" width="16.8" height="16.8" rx="3.4"/><path d="M9.6 3.6v16.8"/>',
    pencil: '<path d="M4.5 19.5l1-4.3L16.2 4.5a2 2 0 012.8 0l.5.5a2 2 0 010 2.8L8.8 18.5z"/><path d="M14.5 6.2l3.3 3.3"/>',
    chart: '<path d="M4.5 4.5v15h15"/><path d="M7.5 15.5l3.2-4.8 3 3 4-6.2"/>',
    omega: '<path d="M5 19.5h4.2c-2.6-1.6-4.2-3.9-4.2-6.8a7 7 0 1114 0c0 2.9-1.6 5.2-4.2 6.8H19"/>',
    image: '<rect x="3.6" y="4.6" width="16.8" height="14.8" rx="2.4"/><path d="M4.4 16l4.4-4.4 3.6 3.6 2.6-2.6 4.6 4.2"/><circle cx="9" cy="9.2" r="1.3"/>',
    download: '<path d="M12 4.5v11M7.5 11.5l4.5 4.5 4.5-4.5M5 19.5h14"/>',
    folder: '<path d="M3.8 6.6a1.6 1.6 0 011.6-1.6h4l2 2.4h7.2a1.6 1.6 0 011.6 1.6v8.4a1.6 1.6 0 01-1.6 1.6H5.4a1.6 1.6 0 01-1.6-1.6z"/>',
    calc: '<rect x="5" y="2.8" width="14" height="18.4" rx="2.4" fill="currentColor" stroke="none"/><rect x="7.4" y="5.2" width="9.2" height="3.4" rx=".8" fill="#fff" stroke="none"/><g fill="#fff" stroke="none"><circle cx="8.6" cy="11.8" r="1"/><circle cx="12" cy="11.8" r="1"/><circle cx="15.4" cy="11.8" r="1"/><circle cx="8.6" cy="15" r="1"/><circle cx="12" cy="15" r="1"/><circle cx="15.4" cy="15" r="1"/><circle cx="8.6" cy="18.2" r="1"/><circle cx="12" cy="18.2" r="1"/><circle cx="15.4" cy="18.2" r="1"/></g>',
    tools: '<circle cx="9.2" cy="14.4" r="5.4" stroke-width="2.4"/><path d="M12.6 4.2l5.4 9.4H7.4" stroke-width="2.4" stroke-linejoin="round"/>',
    gear: '<path fill="currentColor" stroke="none" fill-rule="evenodd" d="M10.3 2.6h3.4l.5 2.4c.5.2 1 .5 1.5.8l2.3-.8 1.7 2.9-1.8 1.6c.1.5.1 1 0 1.6l1.8 1.6-1.7 2.9-2.3-.8c-.5.3-1 .6-1.5.8l-.5 2.4h-3.4l-.5-2.4c-.5-.2-1-.5-1.5-.8l-2.3.8-1.7-2.9 1.8-1.6a5 5 0 010-1.6L4.3 7.9 6 5l2.3.8c.5-.3 1-.6 1.5-.8zM12 9a3 3 0 100 6 3 3 0 000-6z" transform="translate(0 1.2)"/>',
    home: '<path fill="currentColor" stroke="none" d="M12 3.2l9 7.6-1.1 1.2-.9-.7v8.5h-5.2v-5.4H10.2v5.4H5v-8.5l-.9.7L3 10.8z"/>',
    zoomIn: '<circle cx="10.5" cy="10.5" r="6.3"/><path d="M15.2 15.2L20.4 20.4M7.6 10.5h5.8M10.5 7.6v5.8"/>',
    zoomOut: '<circle cx="10.5" cy="10.5" r="6.3"/><path d="M15.2 15.2L20.4 20.4M7.6 10.5h5.8"/>',
    full: '<path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5" stroke-width="2.4"/>',
    check: '<path d="M6 12.5l4 4 8-9" stroke-width="2.4"/>',
    lasso: '<ellipse cx="12" cy="10" rx="7.5" ry="5" stroke-dasharray="2.6 2.4"/><path d="M8 14.6c-1 2 0 4.4 2.4 5"/>',
    marquee: '<rect x="4.5" y="5.5" width="15" height="12" rx="1.4" stroke-dasharray="2.8 2.4"/>',
    ruler: '<rect x="2.8" y="8" width="18.4" height="8" rx="1.4" transform="rotate(-35 12 12)"/><path d="M8.2 8.8l1.4 1.2M10.6 7.1l.9 .7M12.9 5.4l1.4 1.2M5.9 10.5l.9.7" stroke-width="1.2"/>',
    protractor: '<path d="M3.5 18.5h17a8.5 8.5 0 00-17 0z"/><path d="M12 18.5V12M6.4 18.5a5.6 5.6 0 0111.2 0" stroke-width="1.2"/>',
    compass: '<circle cx="12" cy="4.6" r="1.6"/><path d="M12 6.2L6.6 20M12 6.2L17.4 20M8.4 15.2h7.2"/>',
    play: '<path d="M8 5.5l11 6.5-11 6.5z" fill="currentColor"/>',
    pause: '<path d="M8 5.5v13M16 5.5v13" stroke-width="2.6"/>',
    copy: '<rect x="8.4" y="8.4" width="11" height="11" rx="2"/><path d="M15.6 8.4V6a2 2 0 00-2-2H6a2 2 0 00-2 2v7.6a2 2 0 002 2h2.4"/>',
    reset: '<path d="M4.8 12a7.2 7.2 0 107-7.2M4.8 4.6v4.4h4.4"/>',
    bold: '<text x="12" y="17.6" text-anchor="middle" font-family="Quicksand,sans-serif" font-weight="700" font-size="15" fill="currentColor" stroke="none">B</text>',
    italic: '<text x="12" y="17.6" text-anchor="middle" font-family="Georgia,serif" font-style="italic" font-size="15" fill="currentColor" stroke="none">I</text>',
    underline: '<text x="12" y="16.4" text-anchor="middle" font-family="Quicksand,sans-serif" font-weight="600" font-size="14" fill="currentColor" stroke="none">U</text><path d="M7.4 19.6h9.2" stroke-width="1.4"/>',
    strike: '<text x="12" y="17.4" text-anchor="middle" font-family="Quicksand,sans-serif" font-weight="600" font-size="14" fill="currentColor" stroke="none">S</text><path d="M6.6 12.6h10.8" stroke-width="1.4"/>',
    shadow: '<text x="12.6" y="18" text-anchor="middle" font-family="Quicksand,sans-serif" font-weight="800" font-size="15" fill="currentColor" stroke="none">S</text>',
    alignL: '<path d="M5 7h14M5 11h9M5 15h14M5 19h9" stroke-width="1.6"/>',
    alignC: '<path d="M5 7h14M7.5 11h9M5 15h14M7.5 19h9" stroke-width="1.6"/>',
    alignR: '<path d="M5 7h14M10 11h9M5 15h14M10 19h9" stroke-width="1.6"/>',
    alignJ: '<path d="M5 7h14M5 11h14M5 15h14M5 19h14" stroke-width="1.6"/>',
    duplicate: '<rect x="8.4" y="8.4" width="11" height="11" rx="2"/><path d="M15.6 8.4V6a2 2 0 00-2-2H6a2 2 0 00-2 2v7.6a2 2 0 002 2h2.4"/>',
    keyboard: '<rect x="3" y="6" width="18" height="12" rx="2.2"/><path d="M7 10h.01M10 10h.01M13 10h.01M16 10h.01M7.5 14h9" stroke-width="2"/>',
    sparkle: '<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/>',
  };

  /* ---------- geometry tool icons (36 grid, matching Frame 11 content & categories) ---------- */
  const geo = {
    move: ui.move,
    point: ring(16, 19, 5.2) + dot(16, 19, 3) + txt(24, 12, 'A', 11),
    segment: ln(9, 27, 27, 9) + dot(9, 27) + dot(27, 9),
    line: ln(5, 31, 31, 5) + dot(13, 23) + dot(24, 12),
    polygon: '<path d="M18 7L28 27H8z"/>' + dot(18, 7) + dot(28, 27) + dot(8, 27),
    circleC: ring(18, 18, 10.5) + dot(18, 18, 2.2) + dot(26, 11, 2.2),
    midpoint: dot(7, 27) + dot(26, 8) + dot(16.5, 17.5) + ln(7, 27, 26, 8).replace('<path', '<path stroke="none"'),
    perpLine: ln(8, 8, 28, 28) + ln(28, 8, 8, 28),
    perpBis: ln(8, 28, 28, 8) + ln(8, 8, 28, 28) + dot(8, 28) + dot(28, 8),
    parallel: ln(7, 25, 21, 11) + ln(15, 31, 31, 15),
    angBis: ln(8, 28, 27, 8) + ln(8, 28, 28, 22) + ln(8, 28, 8, 8).replace('M8 28L8 8', 'M8 28L8 10') + dot(8, 28) + dot(8, 9) + dot(28, 22),
    tangent: ring(21, 21, 6) + ln(6, 12, 30, 6) + dot(18, 8),
    angle: '<path d="M10 26L24 26M10 26L19 8"/>' + dot(10, 26) + dot(19, 8) + dot(26, 26) + txt(20, 22, 'a', 9),
    angleSize: '<path d="M8 28L28 28M8 28L20 12"/>' + dot(8, 28) + dot(28, 28) + txt(17, 24, 'a', 9) + '<path d="M14 28a6 6 0 00-1.6-4" stroke-width="1.2"/>',
    distance: '<path d="M8 28L28 8M8 28l4-1M8 28l1-4M28 8l-4 1M28 8l-1 4"/>' + txt(12, 14, 'cm', 8),
    area: '<path d="M6 16h24v10H6z" fill="currentColor" stroke="none"/>' + '<path d="M6 16l12 5 12-5" stroke="#fff" stroke-width="1.6"/>' + txt(14, 12, 'cm²', 8),
    segSize: ln(8, 28, 28, 8) + dot(8, 28) + dot(28, 8) + txt(12, 12, 'a', 9),
    ray: ln(8, 28, 31, 5) + dot(8, 28) + dot(19, 17),
    vector: ln(8, 28, 26, 10) + '<path d="M28 8l-8 .7 7.3 7.3z" fill="currentColor"/>' + dot(8, 28),
    circleR: ring(18, 18, 11) + ln(18, 18, 26, 10) + dot(18, 18, 2.2) + dot(26, 10, 2.2),
    compass: ring(18, 18, 10.5) + ring(18, 18, 2.2) + '<path d="M18 4.5v3" stroke-width="1.4"/>',
    semicircle: '<path d="M8 28a11 11 0 1114.5-10.5"/>' + '<path d="M28 12a11 11 0 00-7-2" stroke="none"/>' + dot(28, 14),
    sector: '<path d="M9 8c4-3 10-2 13 2l-9 8z" fill="currentColor" fill-opacity=".18"/>' + '<path d="M13 18L9 8M13 18l9-8"/>' + dot(13, 18) + dot(9, 8) + dot(22, 10),
    regular: '<path d="M18 5l12 9-4.6 14H10.6L6 14z"/>' + dot(18, 5, 2) + dot(30, 14, 2) + dot(25.4, 28, 2) + dot(10.6, 28, 2) + dot(6, 14, 2),
    translate: ln(9, 27, 25, 11) + '<path d="M28 8l-7.5 1 6.5 6.5z" fill="currentColor"/>' + open(30, 6, 2.6) + dot(9, 27),
    rotate: '<path d="M8 28h20M8 28L22 15" /><path d="M8 28L21 15 22 28z" fill="currentColor" fill-opacity=".25" stroke="none"/>' + dot(8, 28) + dot(28, 28) + open(10, 8, 1.6) + txt(18, 25, 'a', 8),
    reflLine: ln(7, 29, 29, 7) + open(30, 6, 2.6) + dot(7, 29, 0),
    reflPoint: dot(6, 28) + dot(16, 18) + open(30, 6, 2.6),
    dilate: dot(8, 28) + dot(17, 19) + open(28, 10, 2.6) + ln(8, 28, 28, 10),
    image: '<rect x="5" y="5" width="26" height="26" rx="3"/><circle cx="13" cy="13" r="2.6"/><path d="M5.6 25l8-8 5 5 4-4 7.8 7.2"/>',
  };
  // Fix: the "point" label colour and the reflect-line stroke (open circles need a visible outline)
  geo.reflLine = '<path d="M7 29L24 12"/>' + '<path d="M18 22l11-11" /><circle cx="30" cy="9" r="2.6" fill="#fff"/>';

  /** Return an <svg> string. `kind` is 'ui' (24 grid) or 'geo' (36 grid). */
  PX.icon = function (name, size = 24, kind = 'ui') {
    const body = (kind === 'geo' ? geo : ui)[name] || '';
    const vb = kind === 'geo' ? 36 : 24;
    return `<svg class="ic" viewBox="0 0 ${vb} ${vb}" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="${kind === 'geo' ? 1.7 : 1.6}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
  };
  PX.icons = { ui, geo };
})();
