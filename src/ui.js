// HUD wiring: palette, tools, toggles, modals, status line.

import { MATERIALS, MATERIAL_ORDER } from './materials.js';

const $ = (id) => document.getElementById(id);
const fmt$ = (v) => '$' + Math.round(v).toLocaleString('en-US');

export class UI {
  constructor(on) {
    this.on = on; // callbacks from Game
    this.toastTimer = null;
    this.buildPalette();

    $('btn-test').onclick = () => on.toggleTest();
    $('tool-draw').onclick = () => on.setTool('draw');
    $('tool-erase').onclick = () => on.setTool('erase');
    $('btn-undo').onclick = () => on.undo();
    $('btn-redo').onclick = () => on.redo();
    $('btn-clear').onclick = () => on.clearDesign();
    $('btn-levels').onclick = () => on.showLevels();
    $('btn-help').onclick = () => this.showHelp();
    $('btn-mute').onclick = () => on.toggleMute();
    $('btn-stress').onclick = () => on.toggleStress();
    $('btn-slow').onclick = () => on.toggleSlow();
    $('btn-follow').onclick = () => on.toggleFollow();
    $('btn-cam').onclick = () => on.resetCamera();
    $('modal-wrap').addEventListener('pointerdown', (e) => {
      if (e.target === $('modal-wrap') && this.modalDismissable) this.closeModal();
    });
  }

  buildPalette() {
    const pal = $('palette');
    pal.innerHTML = '';
    for (const id of MATERIAL_ORDER) {
      const m = MATERIALS[id];
      const b = document.createElement('button');
      b.className = 'mat-btn';
      b.id = 'mat-' + id;
      b.innerHTML = `
        <span class="mat-swatch" style="background:#${m.color.toString(16).padStart(6, '0')}"></span>
        <span><div class="mat-name">${m.name}</div>
        <div class="mat-cost">${fmt$(m.costPerM)}/m · max ${m.maxLen}m</div></span>
        <span class="mat-key">${m.key}</span>`;
      b.title = m.desc;
      b.onclick = () => this.on.setMaterial(id);
      pal.appendChild(b);
    }
  }

  setLevel(level, idx) {
    $('level-name').textContent = `${idx + 1}. ${level.name}`;
    $('level-sub').textContent = level.subtitle;
    $('budget').textContent = fmt$(level.budget);
    $('hint-bar').innerHTML = `💡 ${level.hint}`;
  }

  setCost(cost, budget) {
    const el = $('cost');
    el.textContent = fmt$(cost);
    el.classList.toggle('over', cost > budget);
    const bar = $('budget-bar').firstElementChild;
    const f = Math.min(1, cost / budget);
    bar.style.width = (f * 100).toFixed(1) + '%';
    bar.className = cost > budget ? 'over' : f > 0.85 ? 'warn' : '';
  }

  setMode(mode) {
    const t = $('btn-test');
    const testing = mode === 'test';
    t.textContent = testing ? '■ BACK TO BUILD' : '▶ TEST BRIDGE';
    t.classList.toggle('testing', testing);
    $('left-stack').style.display = testing ? 'none' : '';
    $('hint-bar').style.display = testing ? 'none' : '';
    $('status').classList.toggle('hidden', !testing);
    $('btn-follow').style.display = testing ? '' : 'none';
    $('btn-slow').style.display = testing ? '' : 'none';
  }

  setMaterial(id) {
    document.querySelectorAll('.mat-btn').forEach(b => b.classList.toggle('active', b.id === 'mat-' + id));
  }

  setTool(tool) {
    $('tool-draw').classList.toggle('active', tool === 'draw');
    $('tool-erase').classList.toggle('active', tool === 'erase');
  }

  setToggle(id, val) {
    $(id).classList.toggle('on', !!val);
  }

  setMuted(m) { $('btn-mute').textContent = m ? '🔇' : '🔊'; }

  setStressLegend(show) { $('stress-legend').classList.toggle('hidden', !show); }

  setUndoState(canUndo, canRedo) {
    $('btn-undo').disabled = !canUndo;
    $('btn-redo').disabled = !canRedo;
  }

  status(html) { $('status').innerHTML = html; }

  toast(msg) {
    const t = $('toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => t.classList.remove('show'), 1900);
  }

  // ---------- modals ----------
  showModal(html, dismissable = true) {
    this.modalDismissable = dismissable;
    $('modal').innerHTML = html;
    $('modal-wrap').classList.remove('hidden');
  }

  closeModal() { $('modal-wrap').classList.add('hidden'); }

  get modalOpen() { return !$('modal-wrap').classList.contains('hidden'); }

  showIntro(level, idx, onStart) {
    const vehs = level.vehicles.map(v => v.type).join(', ');
    this.showModal(`
      <h1>Level ${idx + 1} — ${level.name}</h1>
      <div class="sub">${level.subtitle}</div>
      <div class="stats">
        <div class="stat"><div class="v">${fmt$(level.budget)}</div><div class="k">Budget</div></div>
        <div class="stat"><div class="v">${level.gap.x1 - level.gap.x0}m</div><div class="k">Gap</div></div>
        <div class="stat"><div class="v">${level.vehicles.length}</div><div class="k">Vehicles</div></div>
      </div>
      <div class="veh-list">Traffic: ${vehs}</div>
      <div class="hint">💡 ${level.hint}</div>
      <div class="btns"><button class="primary" id="m-start">Start Building</button></div>
    `, true);
    $('m-start').onclick = () => { this.closeModal(); onStart?.(); };
  }

  showWin(stats, { onNext, onReplay, onLevels, isLast }) {
    this.showModal(`
      <h1 class="win">✓ Bridge Holds!</h1>
      <div class="sub">All vehicles made it across.</div>
      <div class="stats">
        <div class="stat"><div class="v">${fmt$(stats.cost)}</div><div class="k">Cost</div></div>
        <div class="stat"><div class="v">${Math.round(stats.maxStress * 100)}%</div><div class="k">Peak Load</div></div>
        <div class="stat"><div class="v">${stats.time.toFixed(1)}s</div><div class="k">Time</div></div>
        ${stats.broken ? `<div class="stat"><div class="v" style="color:var(--warn)">${stats.broken}</div><div class="k">Members Lost</div></div>` : ''}
      </div>
      ${stats.newBest ? '<div class="hint">🏆 New best cost for this level!</div>' : ''}
      <div class="btns">
        ${isLast ? '' : '<button class="primary" id="m-next">Next Level ▶</button>'}
        <button id="m-replay">Improve Design</button>
        <button id="m-levels">Level Select</button>
      </div>
      ${isLast ? '<div class="hint">🎉 That was the last level — you are a certified bridge engineer. Go back and beat your best costs!</div>' : ''}
    `, false);
    if (!isLast) $('m-next').onclick = onNext;
    $('m-replay').onclick = onReplay;
    $('m-levels').onclick = onLevels;
  }

  showFail(reason, { onRetry }) {
    this.showModal(`
      <h1 class="fail">✗ Bridge Failed</h1>
      <div class="sub">${reason}</div>
      <div class="btns"><button class="primary" id="m-retry">Back to Drawing Board</button></div>
    `, false);
    $('m-retry').onclick = onRetry;
  }

  showLevels(levels, progress, onPick) {
    const cards = levels.map((lv, i) => {
      const locked = i > progress.unlocked;
      const best = progress.best?.[i];
      return `<div class="lv-card ${locked ? 'locked' : ''}" data-i="${i}">
        <div class="n">LEVEL ${i + 1}${locked ? ' 🔒' : ''}</div>
        <div class="t">${lv.name}</div>
        <div class="b">${lv.gap.x1 - lv.gap.x0}m gap · ${fmt$(lv.budget)}</div>
        ${best ? `<div class="best">best ${fmt$(best)}</div>` : ''}
      </div>`;
    }).join('');
    this.showModal(`<h1>Levels</h1><div class="lv-grid">${cards}</div>`, true);
    document.querySelectorAll('.lv-card:not(.locked)').forEach(c => {
      c.onclick = () => { this.closeModal(); onPick(+c.dataset.i); };
    });
  }

  showHelp() {
    this.showModal(`
      <h1>How to Play</h1>
      <div class="sub">Design a bridge, then send traffic over it and watch the physics decide.</div>
      <table class="keys">
        <tr><td>Draw</td><td>Left-click and drag between grid points. Keep dragging to chain members.</td></tr>
        <tr><td>Camera</td><td>Right-drag to pan · wheel to zoom. In test mode, left-drag orbits.</td></tr>
        <tr><td>Anchors</td><td>Gold rings are fixed foundation points. Build from them.</td></tr>
        <tr><td>Road Deck</td><td>The only surface vehicles drive on — it must connect both sides.</td></tr>
        <tr><td><kbd>1</kbd>–<kbd>5</kbd></td><td>Select material</td></tr>
        <tr><td><kbd>B</kbd> / <kbd>E</kbd></td><td>Draw / erase tool</td></tr>
        <tr><td><kbd>Z</kbd> / <kbd>Y</kbd></td><td>Undo / redo</td></tr>
        <tr><td><kbd>T</kbd></td><td>Test / back to build</td></tr>
        <tr><td><kbd>S</kbd></td><td>Stress view (blue = compression, red = tension)</td></tr>
        <tr><td><kbd>X</kbd> / <kbd>F</kbd> / <kbd>R</kbd></td><td>Slow-mo / follow camera / reset camera</td></tr>
      </table>
      <div class="hint">Engineering tips: triangles are rigid, squares are not. Concrete crushes nothing but snaps in tension. Cables only pull. Watch members glow red before they fail.</div>
      <div class="btns"><button class="primary" id="m-ok">Got It</button></div>
    `, true);
    $('m-ok').onclick = () => this.closeModal();
  }
}
