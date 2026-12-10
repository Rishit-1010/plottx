/* ==========================================================================
   PLOTTX · util.js
   Tiny shared helpers: DOM builder, toast, safe storage, downloads, colour maths
   and the HSV colour-picker popover (hue x value square, see image 96.pdf).
   Everything hangs off the single global namespace `PX`.
   ========================================================================== */
(function () {
  'use strict';
  const PX = (window.PX = window.PX || {});

  /* ---------- DOM helpers ---------- */
  PX.$ = (sel, root = document) => root.querySelector(sel);
  PX.$$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

  /** Hyperscript-style element builder: h('div', {class:'x', onclick:fn}, child, ...) */
  PX.h = function (tag, attrs, ...kids) {
    const e = document.createElement(tag);
    for (const k in attrs || {}) {
      const v = attrs[k];
      if (v == null || v === false) continue;
      if (k === 'class') e.className = v;
      else if (k === 'html') e.innerHTML = v;
      else if (k === 'style' && typeof v === 'object') Object.assign(e.style, v);
      else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
      else e.setAttribute(k, v === true ? '' : v);
    }
    kids.flat().forEach((c) => c != null && e.append(c.nodeType ? c : document.createTextNode(c)));
    return e;
  };

  PX.clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  PX.uid = (() => { let n = 0; return () => ++n; })();
  PX.raf = (fn) => { let q = false; return () => { if (q) return; q = true; requestAnimationFrame(() => { q = false; fn(); }); }; };
  PX.debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };

  /* ---------- storage (always wrapped: may throw in private windows) ---------- */
  PX.store = {
    get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* ignore */ } },
  };

  /* ---------- toast ---------- */
  PX.toast = function (msg, action) {
    const host = PX.$('#toast');
    if (!host) return;
    host.innerHTML = '';
    host.append(PX.h('span', null, msg));
    if (action) host.append(PX.h('button', { onclick: () => { action.fn(); host.classList.remove('show'); } }, action.label));
    host.classList.add('show');
    clearTimeout(PX.toast._t);
    PX.toast._t = setTimeout(() => host.classList.remove('show'), action ? 6000 : 2400);
  };

  /* ---------- file download (works on GitHub Pages; viewers that sandbox downloads ignore it) ---------- */
  PX.download = function (blob, name) {
    const url = URL.createObjectURL(blob);
    const a = PX.h('a', { href: url, download: name });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  };

  /** Copy text; falls back to a hidden textarea when the Clipboard API is refused. */
  PX.copy = async function (text) {
    try { await navigator.clipboard.writeText(text); PX.toast('Copied'); return; } catch (e) { /* fall through */ }
    const ta = PX.h('textarea', { style: { position: 'fixed', opacity: 0 } });
    ta.value = text; document.body.append(ta); ta.select();
    try { document.execCommand('copy'); PX.toast('Copied'); } catch (e) { PX.toast('Copy not available'); }
    ta.remove();
  };

  /* ---------- colour maths ---------- */
  PX.hsv2hex = function (h, s, v) {
    const f = (n) => { const k = (n + h / 60) % 6; return v - v * s * Math.max(0, Math.min(k, 4 - k, 1)); };
    const x = (n) => Math.round(f(n) * 255).toString(16).padStart(2, '0');
    return '#' + x(5) + x(3) + x(1);
  };
  PX.hex2hsv = function (hex) {
    const n = parseInt(hex.slice(1), 16), r = (n >> 16 & 255) / 255, g = (n >> 8 & 255) / 255, b = (n & 255) / 255;
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
    let h = 0;
    if (d) h = mx === r ? ((g - b) / d + 6) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return { h: h * 60, s: mx ? d / mx : 0, v: mx };
  };

  /* ---------- HSV colour picker (hue across, value down, saturation fixed at 100%) ---------- */
  PX.colorPicker = {
    el: null,
    close() { if (this.el) { this.el.remove(); this.el = null; document.removeEventListener('pointerdown', this._out, true); } },
    open(anchor, hex, onChange) {
      this.close();
      const SIZE = 208;
      const hsv = PX.hex2hsv(hex || '#0b6bff');
      let hue = hsv.h, val = hsv.v || 1;
      const cv = PX.h('canvas', { width: SIZE * 2, height: SIZE * 2, class: 'cp-canvas' });
      const thumb = PX.h('div', { class: 'cp-thumb' });
      const box = PX.h('div', { class: 'cp-pop glass' }, PX.h('div', { class: 'cp-square' }, cv, thumb));
      const g = cv.getContext('2d');
      // Paint hue gradient left→right, then a transparent→black wash top→bottom.
      const hg = g.createLinearGradient(0, 0, cv.width, 0);
      for (let i = 0; i <= 12; i++) hg.addColorStop(i / 12, `hsl(${i * 30},100%,50%)`);
      g.fillStyle = hg; g.fillRect(0, 0, cv.width, cv.height);
      const vg = g.createLinearGradient(0, 0, 0, cv.height);
      vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, '#000');
      g.fillStyle = vg; g.fillRect(0, 0, cv.width, cv.height);
      const place = () => {
        thumb.style.left = (hue / 360) * SIZE + 'px';
        thumb.style.top = (1 - val) * SIZE + 'px';
        thumb.style.background = PX.hsv2hex(hue, 1, val);
      };
      const pick = (e) => {
        const r = cv.getBoundingClientRect();
        hue = PX.clamp((e.clientX - r.left) / r.width, 0, 1) * 360;
        val = 1 - PX.clamp((e.clientY - r.top) / r.height, 0, 1);
        place();
        onChange(PX.hsv2hex(hue, 1, val));
      };
      cv.addEventListener('pointerdown', (e) => { cv.setPointerCapture(e.pointerId); pick(e); cv.onpointermove = pick; });
      cv.addEventListener('pointerup', () => { cv.onpointermove = null; });
      document.body.append(box);
      const a = anchor.getBoundingClientRect(), bw = SIZE + 24, bh = SIZE + 24;
      box.style.left = PX.clamp(a.left + a.width / 2 - bw / 2, 8, innerWidth - bw - 8) + 'px';
      box.style.top = PX.clamp(a.top - bh - 10, 8, innerHeight - bh - 8) + 'px';
      place();
      this.el = box;
      // Close when the user presses anywhere outside the picker.
      this._out = (e) => { if (!box.contains(e.target)) this.close(); };
      setTimeout(() => document.addEventListener('pointerdown', this._out, true), 0);
    },
  };

  /** Small inline text field used by geometry tools (angle, radius, length...). No prompt() — viewers block it. */
  PX.inlineInput = function (host, x, y, label, def, onSubmit, onCancel) {
    const inp = PX.h('input', { type: 'text', value: def, class: 'inl-input', inputmode: 'decimal' });
    const box = PX.h('div', { class: 'inl glass', style: { left: Math.max(8, x) + 'px', top: Math.max(8, y) + 'px' } },
      PX.h('label', null, label), inp,
      PX.h('button', { onclick: () => done(true) }, 'OK'));
    const done = (ok) => { if (!box.parentNode) return; box.remove(); ok ? onSubmit(inp.value) : onCancel && onCancel(); };
    inp.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') done(true); if (e.key === 'Escape') done(false); });
    host.append(box);
    setTimeout(() => { inp.focus(); inp.select(); }, 0);
    return box;
  };
})();
