/* ==========================================================================
   PLOTTX · app.js
   Application shell: workspace switching, the Board menu (Frame 12), split
   screen, autosave, and board-file export / import.
   ========================================================================== */
(function () {
  'use strict';
  const PX = (window.PX = window.PX || {});
  const { $, $$ } = PX;
  const KEY = 'plottx.state.v1';
  const NAMES = { whiteboard: 'Whiteboard', graph: 'Graph Calculator', resistor: 'Resistance Calculator' };
  const mods = () => ({ whiteboard: PX.wb, graph: PX.graph, resistor: PX.resistor });

  const A = (PX.app = { ws: 'whiteboard', split: false, focus: 'whiteboard' });

  A.isVisible = (name) => { const el = $('#ws-' + name); return !!el && !el.hidden; };

  /** Switch the active workspace. */
  A.setWorkspace = function (name) {
    if (!NAMES[name]) return;
    A.ws = name; A.focus = name; A.split = false;
    document.body.classList.remove('split');
    Object.keys(NAMES).forEach((n) => { const el = $('#ws-' + n); el.hidden = n !== name; });
    $$('#menu [data-ws]').forEach((b) => { const on = b.dataset.ws === name; b.classList.toggle('active', on); b.setAttribute('aria-current', on ? 'page' : 'false'); });
    document.title = 'PLOTTX';
    closeMenu(); settle(name); A.changed();
  };
  /** Whiteboard + Graph side by side. */
  A.setSplit = function (on) {
    A.split = !!on;
    if (on) {
      A.ws = 'whiteboard'; A.focus = 'whiteboard';
      $('#ws-whiteboard').hidden = false; $('#ws-graph').hidden = false; $('#ws-resistor').hidden = true;
      document.body.classList.add('split'); settle('whiteboard'); settle('graph');
    } else A.setWorkspace(A.ws);
  };
  function settle(name) { setTimeout(() => { const m = mods()[name]; m && m.show && m.show(); m && m.resize && m.resize(); if (A.split) { PX.wb.resize(); PX.graph.resize(); } }, 30); }

  /* ---------- menu ---------- */
  function openMenu() { document.body.classList.add('menu-open'); $('#menu').setAttribute('aria-hidden', 'false'); const a = $('#menu .active'); a && a.focus(); }
  function closeMenu() { document.body.classList.remove('menu-open'); $('#menu').setAttribute('aria-hidden', 'true'); }
  A.openMenu = openMenu; A.closeMenu = closeMenu;

  /* ---------- save / restore ---------- */
  function collect() { return { app: 'plottx', v: 1, ws: A.ws, whiteboard: PX.wb.serialize(), graph: PX.graph.serialize(), resistor: PX.resistor.serialize() }; }
  function apply(d) {
    if (!d || d.app !== 'plottx') throw new Error('Not a PLOTTX board file');
    d.whiteboard && PX.wb.load(d.whiteboard); d.graph && PX.graph.load(d.graph); d.resistor && PX.resistor.load(d.resistor);
    A.setWorkspace(NAMES[d.ws] ? d.ws : 'whiteboard');
  }
  let t = null;
  A.changed = function () {
    clearTimeout(t);
    t = setTimeout(() => { try { PX.store.set(KEY, collect()); } catch (e) { /* storage full or blocked */ } }, 600);
  };

  const stamp = () => new Date().toISOString().slice(0, 10);
  async function exportPNG() {
    const m = mods()[A.ws]; const blob = m && m.exportPNG ? await m.exportPNG() : null;
    if (!blob) return PX.toast('Could not export this view');
    PX.download(blob, `plottx-${A.ws}-${stamp()}.png`); PX.toast('PNG exported');
  }
  function saveFile() {
    PX.download(new Blob([JSON.stringify(collect())], { type: 'application/json' }), `plottx-board-${stamp()}.json`);
    PX.toast('Board file saved');
  }
  function openFile() {
    const inp = document.createElement('input'); inp.type = 'file'; inp.accept = '.json,application/json';
    inp.onchange = () => {
      const f = inp.files[0]; if (!f) return;
      const fr = new FileReader();
      fr.onload = () => { try { apply(JSON.parse(fr.result)); PX.toast('Board opened'); } catch (e) { PX.toast(e.message || 'Could not open that file'); } };
      fr.readAsText(f);
    };
    inp.click();
  }

  /* ---------- boot ---------- */
  A.init = function () {
    PX.wb.init(); PX.graph.init(); PX.resistor.init();
    // menu icons and wiring
    $$('[data-icon]').forEach((e) => { e.innerHTML = PX.icon(e.dataset.icon, +e.dataset.size || 24); });
    $('#menu-close').innerHTML = PX.icon('panel', 40);
    $$('#menu [data-ws]').forEach((b) => b.addEventListener('click', () => A.setWorkspace(b.dataset.ws)));
    $('#act-png').onclick = () => { closeMenu(); exportPNG(); };
    $('#act-save').onclick = () => { closeMenu(); saveFile(); };
    $('#act-open').onclick = () => { closeMenu(); openFile(); };
    $('#menu-close').onclick = closeMenu; $('#scrim').onclick = closeMenu;
    $$('[data-open-menu]').forEach((b) => b.addEventListener('click', openMenu));
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && document.body.classList.contains('menu-open')) closeMenu(); });
    // restore last session
    try { const raw = PX.store.get(KEY); if (raw) apply(raw); } catch (e) { /* ignore corrupt state */ }
    A.setWorkspace(A.ws || 'whiteboard');
    window.addEventListener('resize', () => settle(A.ws));
  };
  document.addEventListener('DOMContentLoaded', A.init);
})();
