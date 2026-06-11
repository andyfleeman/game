// Visuals for bridge members, joints, vehicles, debris and particles.
// The sim is 2D in X/Y; here every member gets real 3D depth: road is a
// full-width deck, structural members are paired side trusses the vehicles
// pass between.

import * as THREE from 'three';
import { makeAsphaltTexture, makeWoodTexture, makeConcreteTexture } from './environment.js';

const DECK_W = 3.4;
const TRUSS_Z = 1.55;

let asphaltTex = null, woodTex = null, concreteTex = null;
function textures() {
  if (!asphaltTex) {
    asphaltTex = makeAsphaltTexture();
    woodTex = makeWoodTexture();
    concreteTex = makeConcreteTexture();
  }
  return { asphaltTex, woodTex, concreteTex };
}

const _stressColor = new THREE.Color();
function stressTint(base, out, stress, stressView) {
  const a = Math.min(1, Math.abs(stress));
  if (stressView) {
    // green -> yellow -> red (tension) / green -> cyan -> blue (compression)
    if (stress >= 0) out.setHSL(0.33 * (1 - a), 0.95, 0.45 + 0.1 * a);
    else out.setHSL(0.33 + 0.32 * a, 0.95, 0.45 + 0.1 * a);
  } else {
    out.copy(base);
    if (a > 0.5) out.lerp(_stressColor.setHex(0xff2b18), (a - 0.5) * 1.6);
  }
  return out;
}

// One visual per sim beam. All meshes in the group share one material
// instance so tinting is a single material write.
export class BeamVisual {
  constructor(beam, parent) {
    this.beam = beam;
    this.group = new THREE.Group();
    this.materials = [];
    this.baseColor = new THREE.Color(beam.mat.color);
    const len = beam.rest;
    const { asphaltTex, woodTex, concreteTex } = textures();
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
      // broken stub: single tumbling rod
      const mat = new THREE.MeshStandardMaterial({ color: beam.mat.color, roughness: 0.8, transparent: true });
      this.materials.push(mat);
      mk(new THREE.BoxGeometry(len, 0.18, 0.22), mat);
      const side = Math.random() < 0.5 ? -TRUSS_Z : TRUSS_Z;
      this.group.children[0].position.z = beam.mat.id === 'road' ? 0 : side;
    } else
    switch (beam.mat.id) {
      case 'road': {
        const top = new THREE.MeshStandardMaterial({ map: asphaltTex.clone(), roughness: 0.95 });
        top.map.repeat.set(len / 3.4, 1);
        const side = new THREE.MeshStandardMaterial({ color: 0x33333b, roughness: 0.9 });
        this.materials.push(top, side);
        const deck = new THREE.Mesh(new THREE.BoxGeometry(len, 0.3, DECK_W),
          [side, side, top, side, side, side]);
        deck.castShadow = deck.receiveShadow = true;
        this.group.add(deck);
        // curbs
        const curbMat = side;
        mk(new THREE.BoxGeometry(len, 0.12, 0.14), curbMat, 0, 0.2, DECK_W / 2 - 0.07);
        mk(new THREE.BoxGeometry(len, 0.12, 0.14), curbMat, 0, 0.2, -DECK_W / 2 + 0.07);
        break;
      }
      case 'wood': {
        const mat = new THREE.MeshStandardMaterial({ map: woodTex.clone(), roughness: 0.92 });
        mat.map.repeat.set(len / 2, 0.25);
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
        const mat = new THREE.MeshStandardMaterial({ color: 0xb6bcc6, roughness: 0.38, metalness: 0.85 });
        this.materials.push(mat);
        mk(new THREE.BoxGeometry(len, 0.3, 0.2), mat, 0, 0, TRUSS_Z);
        mk(new THREE.BoxGeometry(len, 0.3, 0.2), mat, 0, 0, -TRUSS_Z);
        const nCross = Math.max(1, Math.round(len / 3));
        for (let i = 0; i < nCross; i++) {
          const x = -len / 2 + (len * (i + 0.5)) / nCross;
          mk(new THREE.CylinderGeometry(0.05, 0.05, TRUSS_Z * 2, 6), mat, x, 0, 0, Math.PI / 2, 0, 0);
        }
        // gusset hint at ends
        mk(new THREE.BoxGeometry(0.26, 0.4, 0.26), mat, -len / 2 + 0.1, 0, TRUSS_Z);
        mk(new THREE.BoxGeometry(0.26, 0.4, 0.26), mat, len / 2 - 0.1, 0, TRUSS_Z);
        break;
      }
      case 'concrete': {
        const mat = new THREE.MeshStandardMaterial({ map: concreteTex.clone(), roughness: 0.98 });
        mat.map.repeat.set(len / 2.5, 1);
        this.materials.push(mat);
        mk(new THREE.BoxGeometry(len, 0.5, 0.55), mat, 0, 0, TRUSS_Z * 0.8);
        mk(new THREE.BoxGeometry(len, 0.5, 0.55), mat, 0, 0, -TRUSS_Z * 0.8);
        mk(new THREE.BoxGeometry(len, 0.34, TRUSS_Z * 1.6), mat, 0, 0, 0);
        break;
      }
      case 'cable': {
        const mat = new THREE.MeshStandardMaterial({ color: 0x3a4350, roughness: 0.45, metalness: 0.7 });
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
    for (const m of this.materials) { if (m.map) m.map.dispose(); m.dispose(); }
  }
}
const _tmpColor = new THREE.Color();

// joints rendered as instanced spheres (per side), anchors highlighted
export class JointVisuals {
  constructor(parent) {
    const geo = new THREE.SphereGeometry(0.2, 10, 8);
    const mat = new THREE.MeshStandardMaterial({ color: 0x4d5159, roughness: 0.5, metalness: 0.6 });
    this.mesh = new THREE.InstancedMesh(geo, mat, 600);
    this.mesh.castShadow = true;
    this.mesh.instanceColor = null;
    parent.add(this.mesh);
    this.m4 = new THREE.Matrix4();
    this.colAnchor = new THREE.Color(0xd8a035);
    this.colNode = new THREE.Color(0x4d5159);
    this.parent = parent;
  }

  sync(sim) {
    // joints = nodes participating in at least one live structural beam
    const used = new Map(); // node -> hasRoad
    for (const b of sim.beams) {
      if (b.broken || b.vehicle || b.debris) continue;
      used.set(b.a, (used.get(b.a) || false) || b.mat.id === 'road');
      used.set(b.b, (used.get(b.b) || false) || b.mat.id === 'road');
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

// ---------- vehicles ----------
export class VehicleVisual {
  constructor(vehicle, parent) {
    this.vehicle = vehicle;
    this.parent = parent;
    const t = vehicle.type;
    const g = new THREE.Group();
    this.group = g;
    const body = new THREE.MeshStandardMaterial({ color: t.body, roughness: 0.35, metalness: 0.35 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x23262b, roughness: 0.7 });
    const glass = new THREE.MeshStandardMaterial({ color: 0x9fc4d8, roughness: 0.1, metalness: 0.6 });
    const mk = (geo, mat, x, y, z = 0) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z);
      m.castShadow = true;
      g.add(m);
      return m;
    };
    const W = 2.2;
    if (t.id === 'semi') {
      mk(new THREE.BoxGeometry(2.2, 1.9, W), body, t.length / 2 - 1.1, 1.45);            // cab
      mk(new THREE.BoxGeometry(1.6, 0.5, W * 0.86), glass, t.length / 2 - 1.0, 2.05);     // windshield band
      mk(new THREE.BoxGeometry(t.length - 2.6, 0.5, W), dark, -1.3, 0.7);                 // flatbed
      mk(new THREE.BoxGeometry(t.length - 3.4, 2.1, W * 0.96),
        new THREE.MeshStandardMaterial({ color: 0xc7572e, roughness: 0.6 }), -1.5, 1.95); // container
      mk(new THREE.BoxGeometry(0.3, 0.7, W * 0.9), dark, t.length / 2 + 0.05, 0.8);       // bumper
    } else if (t.id === 'pickup') {
      mk(new THREE.BoxGeometry(t.length * 0.92, 0.55, W), dark, 0, 0.45);                 // frame
      mk(new THREE.BoxGeometry(1.7, 1.0, W * 0.95), body, 0.45, 1.25);                    // cabin
      mk(new THREE.BoxGeometry(1.1, 0.45, W * 0.8), glass, 0.5, 1.85);                    // glass
      mk(new THREE.BoxGeometry(1.5, 0.8, W * 0.95), body, t.length / 2 - 0.95, 0.95);     // hood
      mk(new THREE.BoxGeometry(1.7, 0.75, W * 0.95), body, -t.length / 2 + 0.95, 0.95);   // bed
      mk(new THREE.BoxGeometry(1.3, 0.45, W * 0.7), dark, -t.length / 2 + 0.95, 1.1);     // bed cavity
    } else {
      mk(new THREE.BoxGeometry(t.length * 0.95, 0.7, W * 0.92), body, 0, 0.75);
      mk(new THREE.BoxGeometry(t.length * 0.5, 0.6, W * 0.85), body, -0.1, 1.35);
      mk(new THREE.BoxGeometry(t.length * 0.46, 0.42, W * 0.86), glass, -0.1, 1.4);
    }
    parent.add(g);

    // wheels follow their sim nodes directly
    const wheelMat = new THREE.MeshStandardMaterial({ color: 0x1b1d20, roughness: 0.85 });
    const hubMat = new THREE.MeshStandardMaterial({ color: 0x8e9298, roughness: 0.3, metalness: 0.8 });
    this.wheelMeshes = vehicle.wheels.map(() => {
      const wg = new THREE.Group();
      for (const side of [-1, 1]) {
        const tire = new THREE.Mesh(new THREE.CylinderGeometry(t.wheelR, t.wheelR, 0.3, 18), wheelMat);
        tire.rotation.x = Math.PI / 2;
        tire.position.z = side * (W / 2 + 0.02);
        tire.castShadow = true;
        const hub = new THREE.Mesh(new THREE.CylinderGeometry(t.wheelR * 0.5, t.wheelR * 0.5, 0.32, 8), hubMat);
        hub.rotation.x = Math.PI / 2;
        hub.position.z = side * (W / 2 + 0.02);
        wg.add(tire, hub);
      }
      parent.add(wg);
      return wg;
    });
  }

  sync() {
    const v = this.vehicle;
    // chassis frame from low nodes
    const cx = (v.fLow.x + v.rLow.x) / 2, cy = (v.fLow.y + v.rLow.y) / 2;
    this.group.position.set(cx, cy - 0.35, 0);
    this.group.rotation.z = v.angle;
    v.wheels.forEach((w, i) => {
      const wm = this.wheelMeshes[i];
      wm.position.set(w.node.x, w.node.y, 0);
      wm.rotation.z = -w.spin;
    });
  }

  dispose() {
    this.parent.remove(this.group);
    for (const wm of this.wheelMeshes) this.parent.remove(wm);
    const kill = (o) => o.traverse(c => { if (c.geometry) c.geometry.dispose(); if (c.material) c.material.dispose(); });
    kill(this.group);
    this.wheelMeshes.forEach(kill);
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
    this.live = []; // {x,y,z,vx,vy,vz,life,r,g,b}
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
