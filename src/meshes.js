// Visuals for bridge members, joints, vehicles, debris and particles.
// The sim is 2D in X/Y; here every member gets real 3D depth: road is a
// full-width deck, structural members are paired side trusses the vehicles
// pass between. Vehicles are modeled on real production vehicles with
// extruded body profiles, clearcoat paint, chrome, glass and textured wheels.

import * as THREE from 'three';
import {
  makeAsphaltTexture, makeAsphaltNormal,
  makeWoodTexture, makeWoodNormal,
  makeConcreteTexture, makeConcreteNormal,
} from './environment.js';

const DECK_W = 3.4;
const TRUSS_Z = 1.55;

let _tex = null;
function textures() {
  if (!_tex) {
    _tex = {
      asphalt: makeAsphaltTexture(), asphaltN: makeAsphaltNormal(),
      wood: makeWoodTexture(), woodN: makeWoodNormal(),
      concrete: makeConcreteTexture(), concreteN: makeConcreteNormal(),
    };
  }
  return _tex;
}

const _stressColor = new THREE.Color();
const _tmpColor = new THREE.Color();
function stressTint(base, out, stress, stressView) {
  const a = Math.min(1, Math.abs(stress));
  if (stressView) {
    if (stress >= 0) out.setHSL(0.33 * (1 - a), 0.95, 0.45 + 0.1 * a);
    else out.setHSL(0.33 + 0.32 * a, 0.95, 0.45 + 0.1 * a);
  } else {
    out.copy(base);
    if (a > 0.5) out.lerp(_stressColor.setHex(0xff2b18), (a - 0.5) * 1.6);
  }
  return out;
}

// ---------- bridge members ----------
export class BeamVisual {
  constructor(beam, parent) {
    this.beam = beam;
    this.group = new THREE.Group();
    this.materials = [];
    this.baseColor = new THREE.Color(beam.mat.color);
    const len = beam.rest;
    const tx = textures();
    const mk = (geo, mat, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z);
      m.rotation.set(rx, ry, rz);
      m.castShadow = true;
      m.receiveShadow = true;
      this.group.add(m);
      return m;
    };

    if (beam.debris) {
      const mat = new THREE.MeshStandardMaterial({ color: beam.mat.color, roughness: 0.8, transparent: true });
      this.materials.push(mat);
      mk(new THREE.BoxGeometry(len, 0.18, 0.22), mat);
      const side = Math.random() < 0.5 ? -TRUSS_Z : TRUSS_Z;
      this.group.children[0].position.z = beam.mat.id === 'road' ? 0 : side;
    } else
    switch (beam.mat.id) {
      case 'road': {
        const top = new THREE.MeshStandardMaterial({
          map: tx.asphalt.clone(), normalMap: tx.asphaltN.clone(),
          normalScale: new THREE.Vector2(0.6, 0.6), roughness: 0.93,
        });
        top.map.repeat.set(len / 3.4, 1);
        top.normalMap.repeat.copy(top.map.repeat);
        const side = new THREE.MeshStandardMaterial({ color: 0x2f3036, roughness: 0.9 });
        this.materials.push(top, side);
        const deck = new THREE.Mesh(new THREE.BoxGeometry(len, 0.3, DECK_W),
          [side, side, top, side, side, side]);
        deck.castShadow = deck.receiveShadow = true;
        this.group.add(deck);
        mk(new THREE.BoxGeometry(len, 0.12, 0.14), side, 0, 0.2, DECK_W / 2 - 0.07);
        mk(new THREE.BoxGeometry(len, 0.12, 0.14), side, 0, 0.2, -DECK_W / 2 + 0.07);
        break;
      }
      case 'wood': {
        const mat = new THREE.MeshStandardMaterial({
          map: tx.wood.clone(), normalMap: tx.woodN.clone(),
          normalScale: new THREE.Vector2(0.7, 0.7), roughness: 0.9,
        });
        mat.map.repeat.set(len / 2, 0.25);
        mat.normalMap.repeat.copy(mat.map.repeat);
        this.materials.push(mat);
        mk(new THREE.BoxGeometry(len, 0.26, 0.2), mat, 0, 0, TRUSS_Z);
        mk(new THREE.BoxGeometry(len, 0.26, 0.2), mat, 0, 0, -TRUSS_Z);
        const nCross = Math.max(1, Math.round(len / 2.4));
        for (let i = 0; i < nCross; i++) {
          const x = -len / 2 + (len * (i + 0.5)) / nCross;
          mk(new THREE.BoxGeometry(0.14, 0.14, TRUSS_Z * 2), mat, x, 0, 0);
        }
        break;
      }
      case 'steel': {
        const mat = new THREE.MeshStandardMaterial({ color: 0xaab2bd, roughness: 0.32, metalness: 0.9 });
        this.materials.push(mat);
        mk(new THREE.BoxGeometry(len, 0.3, 0.2), mat, 0, 0, TRUSS_Z);
        mk(new THREE.BoxGeometry(len, 0.3, 0.2), mat, 0, 0, -TRUSS_Z);
        const nCross = Math.max(1, Math.round(len / 3));
        for (let i = 0; i < nCross; i++) {
          const x = -len / 2 + (len * (i + 0.5)) / nCross;
          mk(new THREE.CylinderGeometry(0.05, 0.05, TRUSS_Z * 2, 6), mat, x, 0, 0, Math.PI / 2, 0, 0);
        }
        mk(new THREE.BoxGeometry(0.26, 0.4, 0.26), mat, -len / 2 + 0.1, 0, TRUSS_Z);
        mk(new THREE.BoxGeometry(0.26, 0.4, 0.26), mat, len / 2 - 0.1, 0, TRUSS_Z);
        break;
      }
      case 'concrete': {
        const mat = new THREE.MeshStandardMaterial({
          map: tx.concrete.clone(), normalMap: tx.concreteN.clone(),
          normalScale: new THREE.Vector2(0.5, 0.5), roughness: 0.97,
        });
        mat.map.repeat.set(len / 2.5, 1);
        mat.normalMap.repeat.copy(mat.map.repeat);
        this.materials.push(mat);
        mk(new THREE.BoxGeometry(len, 0.5, 0.55), mat, 0, 0, TRUSS_Z * 0.8);
        mk(new THREE.BoxGeometry(len, 0.5, 0.55), mat, 0, 0, -TRUSS_Z * 0.8);
        mk(new THREE.BoxGeometry(len, 0.34, TRUSS_Z * 1.6), mat, 0, 0, 0);
        break;
      }
      case 'cable': {
        const mat = new THREE.MeshStandardMaterial({ color: 0x2e3640, roughness: 0.4, metalness: 0.8 });
        this.materials.push(mat);
        const g = new THREE.CylinderGeometry(0.05, 0.05, len, 6);
        mk(g, mat, 0, 0, TRUSS_Z, 0, 0, Math.PI / 2);
        mk(g, mat, 0, 0, -TRUSS_Z, 0, 0, Math.PI / 2);
        break;
      }
    }
    parent.add(this.group);
  }

  sync(stressView) {
    const b = this.beam;
    if (b.broken) { this.group.visible = false; return; }
    const ax = b.a.x, ay = b.a.y, bx = b.b.x, by = b.b.y;
    const dx = bx - ax, dy = by - ay;
    const d = Math.hypot(dx, dy) || 1e-6;
    this.group.position.set((ax + bx) / 2, (ay + by) / 2, 0);
    this.group.rotation.z = Math.atan2(dy, dx);
    this.group.scale.x = d / b.rest;
    if (b.debris) {
      const op = Math.max(0, Math.min(1, b.life / 3));
      for (const m of this.materials) m.opacity = op;
      return;
    }
    const tinted = stressTint(this.baseColor, _tmpColor, b.stressSmooth, stressView);
    for (const m of this.materials) {
      if (m.map && !stressView) {
        m.color.setRGB(1, 1, 1);
        if (Math.abs(b.stressSmooth) > 0.5) m.color.lerp(_stressColor.setHex(0xff2b18), (Math.abs(b.stressSmooth) - 0.5) * 1.2);
      } else if (m.map && stressView) {
        m.color.copy(tinted).multiplyScalar(1.6);
      } else {
        m.color.copy(tinted);
      }
    }
  }

  dispose(parent) {
    parent.remove(this.group);
    this.group.traverse(o => { if (o.geometry) o.geometry.dispose(); });
    for (const m of this.materials) { if (m.map) m.map.dispose(); if (m.normalMap) m.normalMap.dispose(); m.dispose(); }
  }
}

// joints rendered as instanced spheres, anchors highlighted
export class JointVisuals {
  constructor(parent) {
    const geo = new THREE.SphereGeometry(0.2, 10, 8);
    const mat = new THREE.MeshStandardMaterial({ color: 0x4d5159, roughness: 0.45, metalness: 0.7 });
    this.mesh = new THREE.InstancedMesh(geo, mat, 600);
    this.mesh.castShadow = true;
    parent.add(this.mesh);
    this.m4 = new THREE.Matrix4();
    this.colAnchor = new THREE.Color(0xd8a035);
    this.colNode = new THREE.Color(0x4d5159);
    this.parent = parent;
  }

  sync(sim) {
    const used = new Map();
    for (const b of sim.beams) {
      if (b.broken || b.vehicle || b.debris) continue;
      used.set(b.a, true);
      used.set(b.b, true);
    }
    let i = 0;
    for (const [n] of used) {
      for (const side of [-TRUSS_Z, TRUSS_Z]) {
        if (i >= 600) break;
        this.m4.makeTranslation(n.x, n.y, side);
        this.mesh.setMatrixAt(i, this.m4);
        this.mesh.setColorAt(i, n.pinned ? this.colAnchor : this.colNode);
        i++;
      }
    }
    this.mesh.count = i;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }

  dispose() {
    this.parent.remove(this.mesh);
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}

// ---------- shared vehicle materials ----------
function paintMat(color) {
  return new THREE.MeshPhysicalMaterial({
    color, metalness: 0.55, roughness: 0.32,
    clearcoat: 1.0, clearcoatRoughness: 0.08,
  });
}
const glassMat = () => new THREE.MeshPhysicalMaterial({ color: 0x11181f, metalness: 0.9, roughness: 0.07 });
const chromeMat = () => new THREE.MeshStandardMaterial({ color: 0xeef1f4, metalness: 1.0, roughness: 0.12 });
const trimMat = () => new THREE.MeshStandardMaterial({ color: 0x1b1d20, roughness: 0.85 });
const headlightMat = () => new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff3d0, emissiveIntensity: 2.2, roughness: 0.2 });
const taillightMat = () => new THREE.MeshStandardMaterial({ color: 0x7a0c0c, emissive: 0xb01010, emissiveIntensity: 1.6, roughness: 0.3 });

// extrude a side profile (x forward, y up, ground-based) across the width
function extrudeProfile(pts, width, mat, { bevel = 0.05, arcs = [] } = {}) {
  const shape = new THREE.Shape();
  shape.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) {
    const p = pts[i];
    if (p.arc) shape.absarc(p.arc[0], p.arc[1], p.arc[2], p.arc[3], p.arc[4], p.arc[5]);
    else shape.lineTo(p[0], p[1]);
  }
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: width - bevel * 2, bevelEnabled: true,
    bevelThickness: bevel, bevelSize: bevel, bevelSegments: 2, steps: 1,
    curveSegments: 10,
  });
  geo.translate(0, 0, -(width - bevel * 2) / 2 - bevel);
  const m = new THREE.Mesh(geo, mat);
  m.castShadow = m.receiveShadow = true;
  return m;
}

const arch = (cx, cy, r) => ({ arc: [cx, cy, r, Math.PI, 0, true] });

// ---------- wheels ----------
const _wheelTexCache = new Map();
function wheelFaceTexture(style) {
  if (_wheelTexCache.has(style)) return _wheelTexCache.get(style);
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d');
  const ctr = 128;
  g.fillStyle = '#0d0e10';
  g.fillRect(0, 0, 256, 256);
  // sidewall rings
  g.strokeStyle = 'rgba(40,42,45,0.9)';
  for (const r of [120, 112, 104]) {
    g.lineWidth = 2.5;
    g.beginPath(); g.arc(ctr, ctr, r, 0, 7); g.stroke();
  }
  const rimR = style === 'truck' ? 72 : 80;
  // rim disc
  const grad = g.createRadialGradient(ctr - 14, ctr - 14, 8, ctr, ctr, rimR);
  grad.addColorStop(0, style === 'truck' ? '#e8eaec' : '#d8dde2');
  grad.addColorStop(1, style === 'truck' ? '#9a9fa6' : '#82888f');
  g.fillStyle = grad;
  g.beginPath(); g.arc(ctr, ctr, rimR, 0, 7); g.fill();
  if (style === 'truck') {
    // steel wheel: hand holes + 10 lugs
    g.fillStyle = '#26282b';
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      g.beginPath(); g.arc(ctr + Math.cos(a) * 42, ctr + Math.sin(a) * 42, 13, 0, 7); g.fill();
    }
    g.fillStyle = '#caced3';
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      g.beginPath(); g.arc(ctr + Math.cos(a) * 20, ctr + Math.sin(a) * 20, 4.5, 0, 7); g.fill();
    }
  } else {
    // alloy: 6 spokes
    g.fillStyle = '#23262a';
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + 0.26;
      g.save();
      g.translate(ctr, ctr); g.rotate(a);
      g.beginPath();
      g.moveTo(14, -9); g.lineTo(rimR - 7, -16); g.lineTo(rimR - 7, 16); g.lineTo(14, 9);
      g.closePath(); g.fill();
      g.restore();
    }
    g.fillStyle = '#caced3';
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      g.beginPath(); g.arc(ctr + Math.cos(a) * 9, ctr + Math.sin(a) * 9, 2.6, 0, 7); g.fill();
    }
  }
  g.fillStyle = '#3a3e43';
  g.beginPath(); g.arc(ctr, ctr, 6, 0, 7); g.fill();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  _wheelTexCache.set(style, t);
  return t;
}

let _treadTex = null;
function treadTexture() {
  if (_treadTex) return _treadTex;
  const c = document.createElement('canvas');
  c.width = 128; c.height = 64;
  const g = c.getContext('2d');
  g.fillStyle = '#141518';
  g.fillRect(0, 0, 128, 64);
  g.fillStyle = '#0a0b0d';
  for (let x = 0; x < 128; x += 16) {
    g.fillRect(x, 0, 7, 64);
    g.fillRect(x + 8, 18, 6, 28);
  }
  _treadTex = new THREE.CanvasTexture(c);
  _treadTex.wrapS = _treadTex.wrapT = THREE.RepeatWrapping;
  _treadTex.repeat.set(10, 1);
  _treadTex.colorSpace = THREE.SRGBColorSpace;
  return _treadTex;
}

function makeWheelPair(R, tireW, track, { style = 'alloy', dual = false } = {}) {
  const g = new THREE.Group();
  const tread = new THREE.MeshStandardMaterial({ map: treadTexture(), roughness: 0.92 });
  const face = new THREE.MeshStandardMaterial({ map: wheelFaceTexture(style), roughness: 0.5, metalness: 0.35 });
  const geo = new THREE.CylinderGeometry(R, R, tireW, 24);
  geo.rotateX(Math.PI / 2);
  for (const side of [-1, 1]) {
    const offs = dual ? [side * (track / 2 - tireW * 0.55), side * (track / 2 + tireW * 0.55)] : [side * track / 2];
    for (const z of offs) {
      const tire = new THREE.Mesh(geo, [tread, face, face]);
      tire.position.z = z;
      tire.castShadow = true;
      g.add(tire);
    }
  }
  return g;
}

// ---------- vehicle model builders (ground-based local Y) ----------
function buildSedan(t) {
  const g = new THREE.Group();
  const paint = paintMat(t.body);
  const w = t.width;
  const a = t.axleXs;
  g.add(extrudeProfile([
    [2.42, 0.30], [2.44, 0.42], [2.46, 0.60], [2.40, 0.74], [1.45, 0.90], [0.85, 0.94],
    [-1.50, 0.99], [-2.32, 0.93], [-2.44, 0.84], [-2.46, 0.48], [-2.42, 0.32], [-2.0, 0.30],
    arch(a[1], 0.34, 0.46), [0.5, 0.30],
    arch(a[0], 0.34, 0.46), [2.42, 0.30],
  ], w * 0.97, paint));
  // greenhouse
  g.add(extrudeProfile([
    [1.02, 0.93], [0.45, 1.40], [-0.68, 1.42], [-1.46, 0.96],
  ], w * 0.86, glassMat(), { bevel: 0.03 }));
  // roof
  const roof = new THREE.Mesh(new THREE.BoxGeometry(1.06, 0.06, w * 0.82), paint);
  roof.position.set(-0.12, 1.43, 0);
  roof.castShadow = true;
  g.add(roof);
  // trim, lights
  const mkBox = (sx, sy, sz, x, y, z, mat) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), mat);
    m.position.set(x, y, z); m.castShadow = true; g.add(m); return m;
  };
  mkBox(0.08, 0.16, w * 0.62, 2.45, 0.52, 0, trimMat());                 // grille
  mkBox(0.06, 0.10, 0.34, 2.45, 0.66, w * 0.30, headlightMat());
  mkBox(0.06, 0.10, 0.34, 2.45, 0.66, -w * 0.30, headlightMat());
  mkBox(0.05, 0.10, 0.40, -2.47, 0.74, w * 0.28, taillightMat());
  mkBox(0.05, 0.10, 0.40, -2.47, 0.74, -w * 0.28, taillightMat());
  mkBox(0.16, 0.09, 0.22, 0.92, 1.04, w * 0.52, paint);                  // mirrors
  mkBox(0.16, 0.09, 0.22, 0.92, 1.04, -w * 0.52, paint);
  return { group: g, frameH: t.wheelR + 0.55 };
}

function buildPickup(t) {
  const g = new THREE.Group();
  const paint = paintMat(t.body);
  const w = t.width;
  const a = t.axleXs;
  g.add(extrudeProfile([
    [2.86, 0.42], [2.92, 0.58], [2.94, 0.80], [2.88, 1.14], [1.60, 1.20], [1.05, 1.24],
    [-0.32, 1.27], [-2.86, 1.29], [-2.94, 1.22], [-2.94, 0.62], [-2.88, 0.44], [-2.45, 0.42],
    arch(a[1], 0.42, 0.56), [0.35, 0.42],
    arch(a[0], 0.42, 0.56), [2.86, 0.42],
  ], w * 0.97, paint));
  // cab
  g.add(extrudeProfile([
    [1.00, 1.22], [0.60, 1.86], [-0.26, 1.88], [-0.40, 1.26],
  ], w * 0.88, glassMat(), { bevel: 0.03 }));
  const mkBox = (sx, sy, sz, x, y, z, mat) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), mat);
    m.position.set(x, y, z); m.castShadow = true; g.add(m); return m;
  };
  mkBox(1.02, 0.07, w * 0.84, 0.16, 1.90, 0, paint);                     // roof
  mkBox(2.2, 0.16, w * 0.78, -1.78, 1.24, 0, trimMat());                 // bed cavity
  mkBox(0.10, 0.55, w * 0.66, 2.93, 0.85, 0, trimMat());                 // grille
  mkBox(0.06, 0.10, w * 0.62, 2.97, 0.86, 0, chromeMat());               // grille bar
  mkBox(0.14, 0.18, w * 0.95, 2.92, 0.40, 0, chromeMat());               // front bumper
  mkBox(0.12, 0.18, w * 0.95, -2.94, 0.46, 0, chromeMat());              // rear bumper
  mkBox(0.07, 0.16, 0.36, 2.96, 1.00, w * 0.34, headlightMat());
  mkBox(0.07, 0.16, 0.36, 2.96, 1.00, -w * 0.34, headlightMat());
  mkBox(0.05, 0.34, 0.18, -2.96, 0.95, w * 0.42, taillightMat());
  mkBox(0.05, 0.34, 0.18, -2.96, 0.95, -w * 0.42, taillightMat());
  mkBox(1.7, 0.07, 0.26, 0.4, 0.50, w * 0.52, trimMat());                // running boards
  mkBox(1.7, 0.07, 0.26, 0.4, 0.50, -w * 0.52, trimMat());
  mkBox(0.18, 0.12, 0.30, 1.02, 1.42, w * 0.54, paint);                  // mirrors
  mkBox(0.18, 0.12, 0.30, 1.02, 1.42, -w * 0.54, paint);
  return { group: g, frameH: t.wheelR + 0.55 };
}

function buildTractor(t) {
  const g = new THREE.Group();
  const paint = paintMat(t.body);
  const w = t.width;
  const a = t.axleXs;
  // hood + cab + roof fairing
  g.add(extrudeProfile([
    [3.10, 0.44], [3.18, 0.64], [3.20, 1.00], [3.12, 1.76], [2.05, 1.86], [1.58, 1.96],
    [1.06, 2.95], [0.55, 3.28], [-0.30, 3.46], [-1.06, 3.42], [-1.14, 2.6],
    [-1.16, 1.06], [-3.10, 1.04], [-3.14, 0.80], [-3.06, 0.56],
    arch(a[2], 0.5, 0.62), [(a[1] + a[2]) / 2, 0.62],
    arch(a[1], 0.5, 0.62), [0.9, 0.50],
    arch(a[0], 0.5, 0.62), [3.10, 0.44],
  ], w * 0.95, paint));
  // windshield + side glass band
  g.add(extrudeProfile([
    [1.64, 1.98], [1.16, 2.88], [-0.98, 2.86], [-1.04, 2.02],
  ], w * 0.88, glassMat(), { bevel: 0.03 }));
  const mkBox = (sx, sy, sz, x, y, z, mat, ry = 0) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), mat);
    m.position.set(x, y, z); m.rotation.y = ry; m.castShadow = true; g.add(m); return m;
  };
  mkBox(0.10, 0.90, w * 0.72, 3.22, 1.28, 0, trimMat());                 // grille
  for (let i = 0; i < 4; i++) mkBox(0.05, 0.07, w * 0.68, 3.27, 0.96 + i * 0.22, 0, chromeMat());
  mkBox(0.16, 0.26, w * 1.0, 3.12, 0.42, 0, trimMat());                  // bumper
  mkBox(0.08, 0.18, 0.40, 3.22, 0.78, w * 0.33, headlightMat());
  mkBox(0.08, 0.18, 0.40, 3.22, 0.78, -w * 0.33, headlightMat());
  // fuel tanks
  const tankGeo = new THREE.CylinderGeometry(0.34, 0.34, 1.35, 16);
  tankGeo.rotateZ(Math.PI / 2);
  for (const s of [-1, 1]) {
    const tank = new THREE.Mesh(tankGeo, chromeMat());
    tank.position.set(-0.1, 0.62, s * (w / 2 - 0.05));
    tank.castShadow = true;
    g.add(tank);
  }
  // exhaust stacks behind cab
  const stackGeo = new THREE.CylinderGeometry(0.07, 0.07, 2.4, 10);
  for (const s of [-1, 1]) {
    const st = new THREE.Mesh(stackGeo, chromeMat());
    st.position.set(-1.05, 2.3, s * (w / 2 - 0.16));
    st.castShadow = true;
    g.add(st);
  }
  mkBox(0.9, 0.10, w * 0.6, -1.95, 1.12, 0, trimMat());                  // fifth wheel plate
  mkBox(0.22, 0.42, 0.26, 1.45, 2.45, w * 0.56, trimMat());              // mirrors
  mkBox(0.22, 0.42, 0.26, 1.45, 2.45, -w * 0.56, trimMat());
  // roof marker lights
  for (let i = -2; i <= 2; i++) {
    mkBox(0.10, 0.06, 0.14, 0.1, 3.50, i * 0.32,
      new THREE.MeshStandardMaterial({ color: 0xcc7a16, emissive: 0xd97c10, emissiveIntensity: 1.6 }));
  }
  return { group: g, frameH: t.wheelR + 0.55 };
}

function trailerSideTexture() {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = '#dcdfe2';
  g.fillRect(0, 0, 512, 256);
  // vertical ribs
  for (let x = 0; x < 512; x += 18) {
    g.fillStyle = 'rgba(255,255,255,0.5)';
    g.fillRect(x, 0, 3, 256);
    g.fillStyle = 'rgba(120,124,130,0.45)';
    g.fillRect(x + 3, 0, 3, 256);
  }
  // weathering streaks
  for (let i = 0; i < 30; i++) {
    g.fillStyle = `rgba(110,112,118,${0.04 + Math.random() * 0.08})`;
    g.fillRect(Math.random() * 512, 0, 2 + Math.random() * 5, 256);
  }
  // stripe
  g.fillStyle = 'rgba(40,70,110,0.85)';
  g.fillRect(0, 196, 512, 16);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

function buildTrailer(tr, width) {
  const g = new THREE.Group();
  const side = new THREE.MeshStandardMaterial({ map: trailerSideTexture(), roughness: 0.5, metalness: 0.25 });
  const shell = new THREE.MeshStandardMaterial({ color: 0xd4d7da, roughness: 0.5, metalness: 0.25 });
  const roofM = new THREE.MeshStandardMaterial({ color: 0xc7cacd, roughness: 0.6, metalness: 0.2 });
  const L = tr.length, H = 2.9, floor = 1.18;
  const box = new THREE.Mesh(new THREE.BoxGeometry(L, H, width), [shell, shell, roofM, shell, side, side]);
  box.position.set(0, floor + H / 2, 0);
  box.castShadow = box.receiveShadow = true;
  g.add(box);
  const mkBox = (sx, sy, sz, x, y, z, mat) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), mat);
    m.position.set(x, y, z); m.castShadow = true; g.add(m); return m;
  };
  mkBox(L * 0.92, 0.16, 0.8, 0, floor - 0.08, 0, trimMat());             // frame rails
  // rear doors: hinge seams
  mkBox(0.04, H * 0.96, width * 0.96, -L / 2 - 0.02, floor + H / 2, 0, shell);
  mkBox(0.03, H * 0.9, 0.05, -L / 2 - 0.05, floor + H / 2, 0, trimMat());
  // rear underride guard + lights
  mkBox(0.08, 0.1, width * 0.85, -L / 2 + 0.05, 0.62, 0, trimMat());
  mkBox(0.06, 0.5, 0.08, -L / 2 + 0.05, 0.9, width * 0.28, trimMat());
  mkBox(0.06, 0.5, 0.08, -L / 2 + 0.05, 0.9, -width * 0.28, trimMat());
  mkBox(0.05, 0.14, 0.3, -L / 2 - 0.05, 1.0, width * 0.36, taillightMat());
  mkBox(0.05, 0.14, 0.3, -L / 2 - 0.05, 1.0, -width * 0.36, taillightMat());
  // landing gear
  mkBox(0.12, 0.62, 0.12, L / 2 - 1.7, 0.78, width * 0.30, trimMat());
  mkBox(0.12, 0.62, 0.12, L / 2 - 1.7, 0.78, -width * 0.30, trimMat());
  // mudflaps
  mkBox(0.05, 0.42, 0.5, tr.axleXs[1] - 0.75, 0.42, width * 0.32, trimMat());
  mkBox(0.05, 0.42, 0.5, tr.axleXs[1] - 0.75, 0.42, -width * 0.32, trimMat());
  return { group: g, frameH: 0.5 + 0.55 + 0.42 };
}

// ---------- vehicle visual ----------
export class VehicleVisual {
  constructor(vehicle, parent) {
    this.vehicle = vehicle;
    this.parent = parent;
    const t = vehicle.type;
    this.parts = []; // {group, body, frameH}

    const addBodyVisual = (built, body) => {
      const wrap = new THREE.Group();
      built.group.position.y = -built.frameH;
      wrap.add(built.group);
      parent.add(wrap);
      this.parts.push({ group: wrap, body, frameH: built.frameH });
    };

    if (t.id === 'car') addBodyVisual(buildSedan(t), vehicle.tractor);
    else if (t.id === 'pickup') addBodyVisual(buildPickup(t), vehicle.tractor);
    else {
      addBodyVisual(buildTractor(t), vehicle.tractor);
      addBodyVisual(buildTrailer(t.trailer, t.width), vehicle.trailerBody);
    }

    // wheels follow their sim nodes; tandems get dual tires
    const track = t.width - 0.32;
    this.wheelMeshes = vehicle.wheels.map((w, i) => {
      const style = t.id === 'semi' ? 'truck' : 'alloy';
      const dual = t.id === 'semi' && i > 0; // all but the steer axle
      const wg = makeWheelPair(w.radius, t.id === 'semi' ? 0.30 : 0.26, track, { style, dual });
      parent.add(wg);
      return wg;
    });
  }

  sync() {
    const v = this.vehicle;
    for (const p of this.parts) {
      const b = p.body;
      p.group.position.set((b.fLow.x + b.rLow.x) / 2, (b.fLow.y + b.rLow.y) / 2, 0);
      p.group.rotation.z = Math.atan2(b.fLow.y - b.rLow.y, b.fLow.x - b.rLow.x);
    }
    v.wheels.forEach((w, i) => {
      const wm = this.wheelMeshes[i];
      wm.position.set(w.node.x, w.node.y, 0);
      wm.rotation.z = -w.spin;
    });
  }

  dispose() {
    const kill = (o) => o.traverse(c => {
      if (c.geometry) c.geometry.dispose();
      if (c.material) (Array.isArray(c.material) ? c.material : [c.material]).forEach(m => m.dispose());
    });
    for (const p of this.parts) { this.parent.remove(p.group); kill(p.group); }
    for (const wm of this.wheelMeshes) { this.parent.remove(wm); kill(wm); }
  }
}

// ---------- particles (breaks, splashes, dust) ----------
export class Particles {
  constructor(parent) {
    this.max = 600;
    this.geo = new THREE.BufferGeometry();
    this.pos = new Float32Array(this.max * 3);
    this.col = new Float32Array(this.max * 3);
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    this.geo.setAttribute('color', new THREE.BufferAttribute(this.col, 3));
    this.mat = new THREE.PointsMaterial({ size: 0.22, vertexColors: true, transparent: true, opacity: 0.95, depthWrite: false });
    this.points = new THREE.Points(this.geo, this.mat);
    this.points.frustumCulled = false;
    parent.add(this.points);
    this.live = [];
    this.parent = parent;
  }

  burst(x, y, color, n = 16, speed = 4, z = 0) {
    const c = new THREE.Color(color);
    for (let i = 0; i < n; i++) {
      if (this.live.length >= this.max) break;
      const a = Math.random() * Math.PI * 2;
      const s = speed * (0.3 + Math.random() * 0.9);
      this.live.push({
        x, y: y + (Math.random() - 0.5) * 0.3, z: z + (Math.random() - 0.5) * 2.5,
        vx: Math.cos(a) * s, vy: Math.abs(Math.sin(a)) * s * 0.9 + 1.5, vz: (Math.random() - 0.5) * s * 0.7,
        life: 0.7 + Math.random() * 0.6,
        r: c.r * (0.7 + Math.random() * 0.5), g: c.g * (0.7 + Math.random() * 0.5), b: c.b * (0.7 + Math.random() * 0.5),
      });
    }
  }

  splash(x, y) {
    this.burst(x, y, 0xcfe8f2, 26, 5.5);
  }

  update(dt) {
    let i = 0;
    for (let k = this.live.length - 1; k >= 0; k--) {
      const p = this.live[k];
      p.life -= dt;
      if (p.life <= 0) { this.live.splice(k, 1); continue; }
      p.vy -= 9.81 * dt;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
    }
    for (const p of this.live) {
      this.pos[i * 3] = p.x; this.pos[i * 3 + 1] = p.y; this.pos[i * 3 + 2] = p.z;
      this.col[i * 3] = p.r; this.col[i * 3 + 1] = p.g; this.col[i * 3 + 2] = p.b;
      i++;
    }
    this.geo.setDrawRange(0, i);
    this.geo.attributes.position.needsUpdate = true;
    this.geo.attributes.color.needsUpdate = true;
  }

  dispose() {
    this.parent.remove(this.points);
    this.geo.dispose();
    this.mat.dispose();
  }
}
