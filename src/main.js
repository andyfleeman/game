// SPAN — Bridge Engineering Simulator
// Game controller: build/test modes, drawing interaction, camera, win/fail
// flow, persistence.

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { LEVELS, levelVehicles, makeSandboxLevel, DEFAULT_SANDBOX } from './levels.js';
import { Design, MIN_BEAM } from './bridge.js';
import { MATERIALS } from './materials.js';
import { Vehicle } from './vehicles.js';
import { Environment } from './environment.js';
import { BeamVisual, JointVisuals, VehicleVisual, Particles } from './meshes.js';
import { AudioEngine } from './audio.js';
import { UI } from './ui.js';

const SAVE_PROGRESS = 'span.progress.v1';
const SAVE_DESIGN = 'span.design.v1.';
export const SANDBOX_INDEX = LEVELS.length;

class Game {
  constructor() {
    const app = document.getElementById('app');
    this.renderer = new THREE.WebGLRenderer({ antialias: true });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.renderer.setSize(innerWidth, innerHeight);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    app.prepend(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(50, innerWidth / innerHeight, 0.1, 2200);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.12;
    this.controls.minDistance = 7;
    this.controls.maxDistance = 170;
    this.controls.maxPolarAngle = 1.52;

    this.setupComposer();
    this.raycaster = new THREE.Raycaster();
    this.plane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
    this.ndc = new THREE.Vector2();
    this.lastT = performance.now();

    this.audio = new AudioEngine();
    this.ui = new UI({
      toggleTest: () => this.toggleTest(),
      setTool: (t) => this.setTool(t),
      setMaterial: (m) => this.setMaterial(m),
      undo: () => this.undo(),
      redo: () => this.redo(),
      clearDesign: () => this.clearDesign(),
      showLevels: () => this.ui.showLevels(LEVELS, this.progress, (i) => this.loadLevel(i)),
      openSandboxSetup: () => this.ui.showSandboxSetup(
        this.progress.sandbox ?? DEFAULT_SANDBOX,
        (cfg) => this.applySandboxConfig(cfg)),
      cycleQuality: () => this.cycleQuality(),
      toggleMute: () => this.toggleMute(),
      toggleStress: () => this.toggleStress(),
      toggleSlow: () => this.toggleSlow(),
      toggleFollow: () => this.toggleFollow(),
      resetCamera: () => this.resetCamera(),
    });

    // state
    this.mode = 'build';
    this.tool = 'draw';
    this.material = 'road';
    this.stressView = false;
    this.slowMo = false;
    this.follow = true;
    this.muted = false;
    this.beamVisuals = new Map(); // sim beam -> BeamVisual
    this.vehicles = []; // {veh, visual, lastX, speed}
    this.drawing = null;
    this.hovered = null;
    this.env = null;
    this.joints = null;
    this.particles = null;

    try { this.progress = JSON.parse(localStorage.getItem(SAVE_PROGRESS)) || {}; }
    catch { this.progress = {}; }
    this.progress.unlocked ??= 0;
    this.progress.best ??= {};
    this.progress.seen ??= {};

    this.buildGhost();
    this.bindInput();
    this.applyQuality();
    this.ui.setMaterial(this.material);
    this.ui.setTool(this.tool);
    this.ui.setToggle('btn-follow', this.follow);

    const start = this.progress.last ?? 0;
    this.loadLevel(start === SANDBOX_INDEX ? start : Math.min(start, this.progress.unlocked));
    this.renderer.setAnimationLoop(() => this.tick());
  }

  // ---------- rendering pipeline ----------
  setupComposer() {
    const rt = new THREE.WebGLRenderTarget(innerWidth, innerHeight, {
      type: THREE.HalfFloatType,
      samples: 4,
    });
    this.composer = new EffectComposer(this.renderer, rt);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.gtao = new GTAOPass(this.scene, this.camera, innerWidth, innerHeight);
    this.gtao.blendIntensity = 0.9;
    this.composer.addPass(this.gtao);
    this.bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.12, 0.4, 0.95);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());
    this.quality = localStorage.getItem('span.quality') ?? 'high';
    this.fpsAvg = 60;
  }

  applyQuality() {
    const q = this.quality;
    this.gtao.enabled = q === 'high';
    this.bloom.enabled = q !== 'low';
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, q === 'low' ? 1.25 : 2));
    this.ui.setQuality(q);
    localStorage.setItem('span.quality', q);
  }

  cycleQuality() {
    this.quality = { high: 'medium', medium: 'low', low: 'high' }[this.quality];
    this.qualityLocked = true; // manual choice disables auto-drop
    this.applyQuality();
  }

  autoQuality(dt) {
    this.fpsAvg += (1 / Math.max(dt, 1e-3) - this.fpsAvg) * 0.02;
    if (this.qualityLocked || this.fpsAvg > 38) return;
    if (this.quality === 'high') { this.quality = 'medium'; this.applyQuality(); this.fpsAvg = 60; }
    else if (this.quality === 'medium') { this.quality = 'low'; this.applyQuality(); this.fpsAvg = 60; }
  }

  // ---------- level lifecycle ----------
  loadLevel(i) {
    this.disposeLevel();
    this.levelIndex = i;
    this.isSandbox = i === SANDBOX_INDEX;
    this.level = this.isSandbox
      ? makeSandboxLevel(this.progress.sandbox ?? DEFAULT_SANDBOX)
      : LEVELS[i];
    this.progress.last = i;
    this.saveProgress();

    this.env = new Environment(this.scene, this.level, this.renderer);
    this.joints = new JointVisuals(this.scene);
    this.particles = new Particles(this.scene);

    const saved = localStorage.getItem(SAVE_DESIGN + this.designKey());
    this.design = saved ? Design.deserialize(saved, this.level) : new Design(this.level);
    this.snapshot = this.design.serialize();
    this.undoStack = [];
    this.redoStack = [];

    this.mode = 'build';
    this.setupBuildSim();
    this.ui.setLevel(this.level, i);
    this.ui.setCost(this.design.cost(), this.level.budget);
    this.ui.setMode('build');
    this.ui.setUndoState(false, false);
    this.ui.setSandbox(this.isSandbox);
    this.env.setBuildMode(true);
    this.applyCameraMode();
    this.resetCamera();

    if (!this.progress.seen[i]) {
      this.progress.seen[i] = true;
      this.saveProgress();
      this.ui.showIntro(this.level, i, null);
    }
  }

  disposeLevel() {
    if (this.mode === 'test') this.audio.engineStop();
    this.clearVisuals();
    this.env?.dispose();
    this.joints?.dispose();
    this.particles?.dispose();
    this.env = this.joints = this.particles = null;
  }

  saveProgress() {
    localStorage.setItem(SAVE_PROGRESS, JSON.stringify(this.progress));
  }

  saveDesign() {
    localStorage.setItem(SAVE_DESIGN + this.designKey(), this.design.serialize());
  }

  designKey() { return this.isSandbox ? 'sb' : this.levelIndex; }

  // sandbox terrain/traffic reconfiguration
  applySandboxConfig(cfg) {
    this.progress.sandbox = cfg;
    this.saveProgress();
    localStorage.removeItem(SAVE_DESIGN + 'sb'); // anchors moved; start clean
    this.loadLevel(SANDBOX_INDEX);
    this.ui.toast('Sandbox site rebuilt');
  }

  // ---------- sim / visuals ----------
  setupBuildSim() {
    this.clearVisuals();
    const { sim } = this.design.buildSim();
    this.sim = sim;
    this.syncVisuals();
  }

  clearVisuals() {
    for (const v of this.beamVisuals.values()) v.dispose(this.scene);
    this.beamVisuals.clear();
    for (const v of this.vehicles) v.visual?.dispose();
    this.vehicles = [];
    this.hovered = null;
  }

  syncVisuals() {
    for (const b of this.sim.beams) {
      if (b.vehicle) continue;
      let vis = this.beamVisuals.get(b);
      if (!vis && !b.broken) {
        vis = new BeamVisual(b, this.scene);
        this.beamVisuals.set(b, vis);
      }
      vis?.sync(this.stressView);
    }
    this.joints.sync(this.sim);
  }

  designChanged() {
    this.undoStack.push(this.snapshot);
    if (this.undoStack.length > 60) this.undoStack.shift();
    this.redoStack = [];
    this.snapshot = this.design.serialize();
    this.saveDesign();
    this.setupBuildSim();
    this.ui.setCost(this.design.cost(), this.level.budget);
    this.ui.setUndoState(true, false);
  }

  restoreSnapshot(s) {
    this.snapshot = s;
    this.design = Design.deserialize(s, this.level);
    this.saveDesign();
    this.setupBuildSim();
    this.ui.setCost(this.design.cost(), this.level.budget);
    this.ui.setUndoState(this.undoStack.length > 0, this.redoStack.length > 0);
  }

  undo() {
    if (this.mode !== 'build' || !this.undoStack.length) return;
    this.redoStack.push(this.snapshot);
    this.restoreSnapshot(this.undoStack.pop());
    this.audio.click();
  }

  redo() {
    if (this.mode !== 'build' || !this.redoStack.length) return;
    this.undoStack.push(this.snapshot);
    this.restoreSnapshot(this.redoStack.pop());
    this.audio.click();
  }

  clearDesign() {
    if (this.mode !== 'build' || !this.design.beams.length) return;
    this.design.clear();
    this.designChanged();
    this.ui.toast('Design cleared — undo to restore');
  }

  // ---------- tools ----------
  setTool(t) {
    this.tool = t;
    this.ui.setTool(t);
    this.cancelDrawing();
  }

  setMaterial(m) {
    this.material = m;
    this.ui.setMaterial(m);
    if (this.tool !== 'draw') this.setTool('draw');
  }

  toggleMute() {
    this.muted = !this.muted;
    this.audio.setMuted(this.muted);
    this.ui.setMuted(this.muted);
  }

  toggleStress() {
    this.stressView = !this.stressView;
    this.ui.setToggle('btn-stress', this.stressView);
    this.ui.setStressLegend(this.stressView);
    this.syncVisuals();
  }

  toggleSlow() {
    this.slowMo = !this.slowMo;
    this.ui.setToggle('btn-slow', this.slowMo);
  }

  toggleFollow() {
    this.follow = !this.follow;
    this.ui.setToggle('btn-follow', this.follow);
  }

  // ---------- camera ----------
  applyCameraMode() {
    const testing = this.mode === 'test';
    this.controls.enableRotate = testing;
    this.controls.mouseButtons = {
      LEFT: testing ? THREE.MOUSE.ROTATE : null,
      MIDDLE: THREE.MOUSE.DOLLY,
      RIGHT: THREE.MOUSE.PAN,
    };
  }

  resetCamera() {
    const lv = this.level;
    const cx = (lv.gap.x0 + lv.gap.x1) / 2;
    const cy = (lv.anchors[0].y + lv.anchors[1].y) / 2 + 1.5;
    const span = lv.gap.x1 - lv.gap.x0;
    const dist = span * 1.25 + 16;
    if (this.mode === 'build') {
      this.camera.position.set(cx, cy + 3, dist);
    } else {
      this.camera.position.set(cx - span * 0.45, cy + span * 0.3 + 4, dist * 0.85);
    }
    this.controls.target.set(cx, cy, 0);
    this.controls.update();
  }

  // ---------- ghost / drawing ----------
  buildGhost() {
    this.ghost = new THREE.Group();
    this.ghostMat = new THREE.MeshBasicMaterial({ color: 0x5ec1ff, transparent: true, opacity: 0.55, depthWrite: false });
    this.ghostBeam = new THREE.Mesh(new THREE.BoxGeometry(1, 0.26, 0.6), this.ghostMat);
    const sphereGeo = new THREE.SphereGeometry(0.22, 10, 8);
    this.ghostA = new THREE.Mesh(sphereGeo, this.ghostMat);
    this.ghostB = new THREE.Mesh(sphereGeo, this.ghostMat);
    this.ghost.add(this.ghostBeam, this.ghostA, this.ghostB);
    this.ghost.visible = false;
    this.scene.add(this.ghost);

    this.cursorMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.7, depthWrite: false });
    this.snapCursor = new THREE.Mesh(new THREE.SphereGeometry(0.18, 10, 8), this.cursorMat);
    this.snapCursor.visible = false;
    this.scene.add(this.snapCursor);
  }

  pointerPlane(e) {
    const r = this.renderer.domElement.getBoundingClientRect();
    this.ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    this.raycaster.setFromCamera(this.ndc, this.camera);
    const out = new THREE.Vector3();
    return this.raycaster.ray.intersectPlane(this.plane, out) ? out : null;
  }

  cancelDrawing() {
    this.drawing = null;
    this.ghost.visible = false;
  }

  nearestBeam(p, maxDist = 0.65) {
    let best = null, bestD = maxDist;
    for (const b of this.design.beams) {
      const a = this.design.node(b.a), c = this.design.node(b.b);
      const abx = c.x - a.x, aby = c.y - a.y;
      const len2 = abx * abx + aby * aby || 1e-9;
      let t = ((p.x - a.x) * abx + (p.y - a.y) * aby) / len2;
      t = Math.max(0, Math.min(1, t));
      const d = Math.hypot(p.x - (a.x + abx * t), p.y - (a.y + aby * t));
      if (d < bestD) { bestD = d; best = b; }
    }
    return best;
  }

  setHover(designBeam) {
    if (this.hovered === designBeam) return;
    const tint = (db, on) => {
      for (const [sb, vis] of this.beamVisuals) {
        if (sb.designId !== db.id) continue;
        for (const m of vis.materials) {
          if (m.emissive) {
            m.emissive.setHex(on ? 0xcc2222 : 0x000000);
            m.emissiveIntensity = on ? 0.7 : 1;
          }
        }
      }
    };
    if (this.hovered) tint(this.hovered, false);
    this.hovered = designBeam;
    if (designBeam) tint(designBeam, true);
  }

  onPointerDown(e) {
    if (this.mode !== 'build' || this.ui.modalOpen || e.button !== 0) return;
    this.audio.ensure();
    const p = this.pointerPlane(e);
    if (!p) return;
    if (this.tool === 'erase') {
      const b = this.nearestBeam(p);
      if (b) {
        this.design.removeBeam(b.id);
        this.designChanged();
        this.audio.click();
      }
      return;
    }
    const snap = this.design.snapPoint(p.x, p.y);
    this.drawing = { start: snap };
    this.updateGhost(snap, snap, null);
    this.renderer.domElement.setPointerCapture(e.pointerId);
  }

  onPointerMove(e) {
    if (this.mode === 'build' && !this.ui.modalOpen) {
      const p = this.pointerPlane(e);
      if (!p) return;
      if (this.drawing) {
        const end = this.design.snapPoint(p.x, p.y);
        const v = this.design.validateBeam(this.drawing.start, end, this.material, this.level.budget);
        this.drawing.end = end;
        this.drawing.valid = v;
        this.updateGhost(this.drawing.start, end, v);
      } else if (this.tool === 'draw') {
        const snap = this.design.snapPoint(p.x, p.y);
        const ok = this.design.inBuildArea(snap.x, snap.y);
        this.snapCursor.visible = ok;
        this.snapCursor.position.set(snap.x, snap.y, 0);
        this.cursorMat.color.setHex(snap.node ? 0xffc24d : 0xffffff);
      } else if (this.tool === 'erase') {
        this.setHover(this.nearestBeam(p));
      }
    }
  }

  onPointerUp(e) {
    if (!this.drawing) return;
    const { start, end, valid } = this.drawing;
    this.cancelDrawing();
    if (!end) return;
    const len = Math.hypot(end.x - start.x, end.y - start.y);
    if (len < MIN_BEAM) return; // treat as a click, no toast
    if (!valid?.ok) {
      this.ui.toast(valid?.reason ?? 'Invalid member');
      return;
    }
    this.design.addBeam(start, end, this.material);
    this.designChanged();
    this.audio.click();
  }

  updateGhost(a, b, valid) {
    this.ghost.visible = true;
    this.snapCursor.visible = false;
    const dx = b.x - a.x, dy = b.y - a.y;
    const len = Math.max(0.05, Math.hypot(dx, dy));
    this.ghostBeam.position.set((a.x + b.x) / 2, (a.y + b.y) / 2, 0);
    this.ghostBeam.rotation.z = Math.atan2(dy, dx);
    this.ghostBeam.scale.x = len;
    this.ghostA.position.set(a.x, a.y, 0);
    this.ghostB.position.set(b.x, b.y, 0);
    const col = valid == null ? 0x5ec1ff : valid.ok ? MATERIALS[this.material].color : 0xff4444;
    this.ghostMat.color.setHex(col === 0x3d3d46 ? 0x8d8d96 : col); // road would be invisible-dark
  }

  // ---------- test mode ----------
  toggleTest() {
    if (this.mode === 'build') this.startTest();
    else this.stopTest();
  }

  startTest() {
    if (!this.design.beams.some(b => b.mat === 'road')) {
      this.ui.toast('Vehicles need a Road Deck — draw some road first');
      return;
    }
    if (this.design.cost() > this.level.budget + 1e-6) {
      this.ui.toast('Design is over budget');
      return;
    }
    this.cancelDrawing();
    this.snapCursor.visible = false;
    this.setHover(null);
    this.clearVisuals();

    const { sim } = this.design.buildSim();
    this.sim = sim;
    sim.onBreak = (beam) => {
      const mx = (beam.a.x + beam.b.x) / 2, my = (beam.a.y + beam.b.y) / 2;
      this.particles.burst(mx, my, beam.mat.color, 18, 4.5);
      this.particles.burst(mx, my, 0xd8d2c2, 8, 3);
      this.audio.snap();
      if (this.firstBreaks < 2) {
        this.autoSlowUntil = this.testTime + 1.3;
        this.firstBreaks++;
      }
    };
    sim.onSplash = (n) => {
      if (n.y > this.level.waterY - 1.5) {
        this.particles.splash(n.x, this.level.waterY);
        this.audio.splash();
      }
    };

    this.schedule = levelVehicles(this.level).map(v => ({
      type: v.type,
      at: sim.settleTime + 0.5 + v.delay,
      spawned: false,
    }));
    this.testTime = 0;
    this.firstBreaks = 0;
    this.autoSlowUntil = -1;
    this.result = null;
    this.resultShown = false;
    this.mode = 'test';
    this.env.setBuildMode(false);
    this.ui.setMode('test');
    this.applyCameraMode();
    this.audio.ensure();
    this.audio.engineStart();
    this.syncVisuals();
  }

  stopTest() {
    this.mode = 'build';
    this.audio.engineStop();
    this.ui.closeModal();
    this.setupBuildSim();
    this.env.setBuildMode(true);
    this.ui.setMode('build');
    this.applyCameraMode();
  }

  updateTest(dt) {
    const lv = this.level;
    const timeScale = this.slowMo ? 0.25 : (this.testTime < this.autoSlowUntil ? 0.3 : 1);
    // fixed-timestep accumulator: stays real-time even when rendering is slow
    const h = 1 / 60;
    this.acc = Math.min((this.acc ?? 0) + dt * timeScale, h * 8);
    let stepped = 0;
    while (this.acc >= h) {
      this.sim.step(h, 1);
      this.acc -= h;
      stepped += h;
    }
    this.testTime += stepped;

    // spawns
    for (const s of this.schedule) {
      if (!s.spawned && this.testTime >= s.at) {
        s.spawned = true;
        const veh = new Vehicle(this.sim, s.type, lv.spawnX, lv.groundY(lv.spawnX));
        veh.start();
        const visual = new VehicleVisual(veh, this.scene);
        this.vehicles.push({ veh, visual, lastX: veh.x, speed: 0 });
      }
    }

    // vehicles
    let leadSpeed = 0;
    for (const v of this.vehicles) {
      v.veh.update(lv);
      if (stepped > 0) v.speed += ((v.veh.x - v.lastX) / stepped - v.speed) * 0.2;
      v.lastX = v.veh.x;
      if (!v.offstage && v.veh.x > lv.despawnX) {
        v.offstage = true;
        v.visual.dispose();
        v.visual = null;
        for (const n of v.veh.allNodes) n.dead = true;
      }
      v.visual?.sync();
      if (!v.veh.done && !v.veh.failed) leadSpeed = Math.max(leadSpeed, Math.abs(v.speed));
    }
    this.audio.engineUpdate(leadSpeed * timeScale, dt);

    // creaks
    let maxStress = 0;
    for (const b of this.sim.beams) {
      if (!b.broken && !b.vehicle && !b.debris) maxStress = Math.max(maxStress, Math.abs(b.stressSmooth));
    }
    if (maxStress > 0.62) this.audio.creak(Math.min(1, (maxStress - 0.55) * 2));

    // status line
    this.updateStatus();

    // outcome
    if (!this.result) {
      const failedVeh = this.vehicles.find(v => v.veh.failed);
      const allSpawned = this.schedule.every(s => s.spawned);
      if (failedVeh) {
        this.result = { win: false, reason: `The ${failedVeh.veh.type.name.toLowerCase()} ${failedVeh.veh.failReason}.` };
        this.resultAt = this.testTime + 1.6;
      } else if (allSpawned && this.vehicles.length && this.vehicles.every(v => v.veh.done)) {
        this.result = { win: true };
        this.resultAt = this.testTime + 0.9;
      } else if (this.testTime > lv.timeLimit) {
        this.result = { win: false, reason: 'Time ran out — traffic never made it across.' };
        this.resultAt = this.testTime;
      }
    }
    if (this.result && !this.resultShown && this.testTime >= this.resultAt) {
      this.resultShown = true;
      this.result.win ? this.handleWin() : this.handleFail();
    }

    // camera follow
    if (this.follow) {
      const lead = this.vehicles.find(v => !v.veh.done && !v.veh.failed && !v.offstage)
        ?? this.vehicles.filter(v => !v.offstage).at(-1);
      if (lead) {
        const t = this.controls.target;
        t.x += (lead.veh.x - t.x) * Math.min(1, dt * 2.5);
        t.y += (lead.veh.y + 1.2 - t.y) * Math.min(1, dt * 2.5);
      }
    }

    if ((this.compactTimer = (this.compactTimer ?? 0) + dt) > 4) {
      this.compactTimer = 0;
      // drop visuals of expired debris before compacting
      for (const [b, vis] of this.beamVisuals) {
        if (b.broken) { vis.dispose(this.scene); this.beamVisuals.delete(b); }
      }
      this.sim.compact();
    }

    this.syncVisuals();
    this.particles.update(dt);
  }

  updateStatus() {
    const icons = { car: '🚗', pickup: '🛻', semi: '🚛' };
    const settling = this.testTime < this.sim.settleTime + 0.4;
    let html = settling ? '🔍 Inspecting structure…' : '';
    if (!settling) {
      html = this.schedule.map((s, i) => {
        const v = this.vehicles[i];
        const cls = !s.spawned ? 'veh' : v?.veh.failed ? 'veh failed' : v?.veh.done ? 'veh done' : 'veh';
        const mark = !s.spawned ? '·' : v?.veh.failed ? '✗' : v?.veh.done ? '✓' : '→';
        return `<span class="${cls}">${icons[s.type.id] ?? '🚗'} ${mark}</span>`;
      }).join('') + `<span class="dim" style="margin-left:10px">${this.testTime.toFixed(0)}s / ${this.level.timeLimit}s</span>`;
    }
    this.ui.status(html);
  }

  handleWin() {
    const cost = this.design.cost();
    const stats = {
      cost,
      maxStress: Math.min(this.sim.maxStressSeen, 1),
      time: this.testTime,
      broken: this.sim.brokenCount,
      newBest: false,
    };
    if (!this.isSandbox) {
      const best = this.progress.best[this.levelIndex];
      if (best == null || cost < best) {
        this.progress.best[this.levelIndex] = Math.round(cost);
        stats.newBest = best != null;
      }
      this.progress.unlocked = Math.max(this.progress.unlocked, Math.min(this.levelIndex + 1, LEVELS.length - 1));
      this.saveProgress();
    }
    this.audio.engineStop();
    this.audio.jingle(true);
    const isLast = this.levelIndex >= LEVELS.length - 1;
    this.ui.showWin(stats, {
      isLast,
      sandbox: this.isSandbox,
      onNext: () => { this.ui.closeModal(); this.loadLevel(this.levelIndex + 1); },
      onReplay: () => { this.stopTest(); },
      onLevels: () => {
        this.stopTest();
        this.ui.showLevels(LEVELS, this.progress, (i) => this.loadLevel(i));
      },
    });
  }

  handleFail() {
    this.audio.engineStop();
    this.audio.jingle(false);
    this.ui.showFail(this.result.reason, {
      onRetry: () => { this.stopTest(); },
    });
  }

  // ---------- input ----------
  bindInput() {
    const el = this.renderer.domElement;
    el.addEventListener('pointerdown', (e) => this.onPointerDown(e));
    el.addEventListener('pointermove', (e) => this.onPointerMove(e));
    el.addEventListener('pointerup', (e) => this.onPointerUp(e));
    el.addEventListener('contextmenu', (e) => e.preventDefault());
    addEventListener('resize', () => {
      this.camera.aspect = innerWidth / innerHeight;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(innerWidth, innerHeight);
      this.composer.setSize(innerWidth, innerHeight);
    });
    addEventListener('keydown', (e) => {
      if (e.target.tagName === 'INPUT') return;
      const k = e.key.toLowerCase();
      if ((e.ctrlKey || e.metaKey) && k === 'z') { e.shiftKey ? this.redo() : this.undo(); e.preventDefault(); return; }
      if ((e.ctrlKey || e.metaKey) && k === 'y') { this.redo(); e.preventDefault(); return; }
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      switch (k) {
        case '1': case '2': case '3': case '4': case '5': {
          const mat = Object.values(MATERIALS).find(m => m.key === k);
          if (mat && this.mode === 'build') this.setMaterial(mat.id);
          break;
        }
        case 'b': this.setTool('draw'); break;
        case 'e': this.setTool('erase'); break;
        case 'z': this.undo(); break;
        case 'y': this.redo(); break;
        case 't': if (!this.ui.modalOpen) this.toggleTest(); break;
        case 's': this.toggleStress(); break;
        case 'x': if (this.mode === 'test') this.toggleSlow(); break;
        case 'f': if (this.mode === 'test') this.toggleFollow(); break;
        case 'r': this.resetCamera(); break;
        case 'escape':
          if (this.drawing) this.cancelDrawing();
          else if (this.ui.modalOpen && this.ui.modalDismissable) this.ui.closeModal();
          break;
      }
    });
  }

  // ---------- main loop ----------
  tick() {
    const now = performance.now();
    const dt = Math.min((now - this.lastT) / 1000, 0.25);
    this.lastT = now;
    this.env?.update(dt);
    if (this.mode === 'test' && !this.ui.modalOpen) this.updateTest(dt);
    else if (this.mode === 'test') { this.particles.update(dt); }
    this.controls.update();
    this.autoQuality(dt);
    if (this.quality === 'low') this.renderer.render(this.scene, this.camera);
    else this.composer.render();
  }
}

window.__game = new Game();
