// 3D environment: atmospheric sky + PBR environment lighting, reflective
// water, terrain generated from the level's side profile with detail maps,
// vegetation, and the build-mode blueprint grid. Everything procedural.

import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';
import { Water } from 'three/addons/objects/Water.js';

// late-afternoon sun: warm, long-ish shadows, good cliff definition
export const SUN_DIR = new THREE.Vector3(0.42, 0.50, 0.76).normalize();

// ---------- tiny deterministic value noise ----------
function hash2(ix, iz) {
  let h = (ix * 374761393 + iz * 668265263) | 0;
  h = (h ^ (h >> 13)) * 1274126177;
  return (((h ^ (h >> 16)) >>> 0) / 4294967295) * 2 - 1;
}
function smooth(t) { return t * t * (3 - 2 * t); }
function vnoise(x, z) {
  const ix = Math.floor(x), iz = Math.floor(z);
  const fx = smooth(x - ix), fz = smooth(z - iz);
  const a = hash2(ix, iz), b = hash2(ix + 1, iz);
  const c = hash2(ix, iz + 1), d = hash2(ix + 1, iz + 1);
  return a + (b - a) * fx + (c - a) * fz + (a - b - c + d) * fx * fz;
}
function fbm(x, z) {
  return vnoise(x, z) + 0.5 * vnoise(x * 2.1 + 7, z * 2.1 + 3) + 0.25 * vnoise(x * 4.3 + 13, z * 4.3 + 5);
}
const clamp01 = (v) => Math.max(0, Math.min(1, v));
const sstep = (a, b, v) => clamp01((v - a) / (b - a)) ** 2 * (3 - 2 * clamp01((v - a) / (b - a)));

export function terrainHeight(level, x, z) {
  const base = level.groundY(x);
  const lat = sstep(3.4, 18, Math.abs(z));
  const n = fbm(x * 0.07, z * 0.07) * 3.2 + fbm(x * 0.25, z * 0.25) * 0.7;
  return base + n * lat + lat * 0.6;
}

// ---------- procedural canvas textures ----------
function canvasTex(size, draw, repX = 1, repY = 1, srgb = true) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  draw(c.getContext('2d'), size);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repX, repY);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

// tangent-space normal map derived from a height function
function normalMapFromHeight(size, heightFn, strength = 1, repX = 1, repY = 1) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  const img = g.createImageData(size, size);
  const h = (x, y) => heightFn(((x % size) + size) % size, ((y % size) + size) % size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (h(x + 1, y) - h(x - 1, y)) * strength;
      const dy = (h(x, y + 1) - h(x, y - 1)) * strength;
      const inv = 1 / Math.hypot(dx, dy, 1);
      const i = (y * size + x) * 4;
      img.data[i] = (-dx * inv * 0.5 + 0.5) * 255;
      img.data[i + 1] = (dy * inv * 0.5 + 0.5) * 255;
      img.data[i + 2] = inv * 255;
      img.data[i + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repX, repY);
  t.anisotropy = 4;
  return t;
}

export function makeAsphaltTexture() {
  return canvasTex(512, (g, s) => {
    g.fillStyle = '#3c3c42';
    g.fillRect(0, 0, s, s);
    for (let i = 0; i < 14000; i++) {
      const v = 42 + Math.random() * 46;
      g.fillStyle = `rgba(${v},${v},${v + 6},${0.2 + Math.random() * 0.35})`;
      const r = Math.random() < 0.94 ? 1.4 : 3;
      g.fillRect(Math.random() * s, Math.random() * s, r, r);
    }
    // faint tire wear bands
    g.fillStyle = 'rgba(28,28,32,0.18)';
    g.fillRect(0, s * 0.20, s, s * 0.13);
    g.fillRect(0, s * 0.64, s, s * 0.13);
    // center dashes
    g.fillStyle = '#cdb44e';
    for (let x = 14; x < s; x += 88) g.fillRect(x, s / 2 - 5, 46, 9);
    // edge lines
    g.fillStyle = 'rgba(222,222,222,0.8)';
    g.fillRect(0, 22, s, 7);
    g.fillRect(0, s - 30, s, 7);
  });
}

export function makeAsphaltNormal() {
  return normalMapFromHeight(256, (x, y) => fbm(x * 0.18, y * 0.18) * 1.6 + vnoise(x * 0.9, y * 0.9) * 0.7, 1.6);
}

export function makeWoodTexture() {
  return canvasTex(512, (g, s) => {
    g.fillStyle = '#7d5226';
    g.fillRect(0, 0, s, s);
    for (let y = 0; y < s; y++) {
      const v = Math.sin(y * 0.22) * 13 + fbm(y * 0.06, 3) * 22;
      g.fillStyle = `rgba(${100 + v | 0},${60 + v * 0.6 | 0},${26},0.5)`;
      g.fillRect(0, y, s, 1);
    }
    g.strokeStyle = 'rgba(52,30,10,0.55)';
    for (let i = 0; i < 22; i++) {
      g.lineWidth = 0.8 + Math.random() * 1.8;
      const y = Math.random() * s;
      g.beginPath(); g.moveTo(0, y);
      g.bezierCurveTo(s * 0.3, y + 10, s * 0.6, y - 10, s, y + 5);
      g.stroke();
    }
    // knots
    for (let i = 0; i < 4; i++) {
      const x = Math.random() * s, y = Math.random() * s;
      g.strokeStyle = 'rgba(48,28,10,0.7)';
      for (let r = 2; r < 12; r += 2.5) {
        g.beginPath(); g.ellipse(x, y, r * 1.6, r, 0, 0, 7); g.stroke();
      }
    }
  });
}

export function makeWoodNormal() {
  return normalMapFromHeight(256, (x, y) => Math.sin(y * 0.22) * 1.4 + fbm(x * 0.05, y * 0.3) * 1.8, 1.2);
}

export function makeConcreteTexture() {
  return canvasTex(512, (g, s) => {
    g.fillStyle = '#9d9a93';
    g.fillRect(0, 0, s, s);
    for (let i = 0; i < 9000; i++) {
      const v = 130 + Math.random() * 60;
      g.fillStyle = `rgba(${v},${v - 3},${v - 9},0.28)`;
      g.fillRect(Math.random() * s, Math.random() * s, 2, 2);
    }
    // pour seams + form tie holes
    g.strokeStyle = 'rgba(82,80,74,0.5)';
    g.lineWidth = 3;
    g.strokeRect(6, 6, s - 12, s - 12);
    g.fillStyle = 'rgba(70,68,62,0.6)';
    for (const fx of [0.25, 0.75]) for (const fy of [0.25, 0.75]) {
      g.beginPath(); g.arc(s * fx, s * fy, 5, 0, 7); g.fill();
    }
    // streaks
    for (let i = 0; i < 12; i++) {
      const x = Math.random() * s;
      g.fillStyle = `rgba(60,58,54,${0.05 + Math.random() * 0.1})`;
      g.fillRect(x, 0, 2 + Math.random() * 8, s);
    }
  });
}

export function makeConcreteNormal() {
  return normalMapFromHeight(256, (x, y) => fbm(x * 0.1, y * 0.1) * 1.2, 0.8);
}

function makeWaterNormals() {
  return normalMapFromHeight(256, (x, y) =>
    fbm(x * 0.06, y * 0.06) * 3 + fbm(x * 0.21 + 31, y * 0.21 + 17) * 1.4, 2.2, 1, 1);
}

function makeGroundDetail() {
  // near-neutral multiplicative noise (keeps vertex colors authoritative)
  return canvasTex(256, (g, s) => {
    g.fillStyle = '#e9e9e9';
    g.fillRect(0, 0, s, s);
    for (let i = 0; i < 9000; i++) {
      const v = 190 + Math.random() * 64;
      g.fillStyle = `rgba(${v},${v},${v},0.5)`;
      g.fillRect(Math.random() * s, Math.random() * s, 2, 2);
    }
  }, 90, 90);
}

function makeGroundNormal() {
  return normalMapFromHeight(256, (x, y) => fbm(x * 0.08, y * 0.08) * 2.2 + vnoise(x * 0.4, y * 0.4), 1.1, 90, 90);
}

// ---------- shared PBR environment ----------
// Generated from a bounded LDR equirect canvas (gradient sky + sun blob)
// rather than PMREM-ing the physical Sky shader: the shader's HDR sun disk
// can blow up to NaN in the PMREM blur on some GL stacks, which poisons
// every PBR material in the scene.
let _envTex = null;
export function ensureEnvironment(renderer) {
  if (_envTex) return _envTex;
  const W = 512, H = 256;
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d');
  const grad = g.createLinearGradient(0, 0, 0, H);
  grad.addColorStop(0.0, '#2e6cb8');   // zenith
  grad.addColorStop(0.42, '#8fbbe0');
  grad.addColorStop(0.52, '#e8e3d2');  // horizon glow
  grad.addColorStop(0.56, '#9a8f74');  // ground horizon
  grad.addColorStop(1.0, '#4a4436');   // below
  g.fillStyle = grad;
  g.fillRect(0, 0, W, H);
  // sun blob at SUN_DIR (equirect: u from atan2(z,x), v from acos(y))
  const su = (Math.atan2(SUN_DIR.z, SUN_DIR.x) / (2 * Math.PI) + 0.5) * W;
  const sv = (Math.acos(SUN_DIR.y) / Math.PI) * H;
  const sun = g.createRadialGradient(su, sv, 2, su, sv, 46);
  sun.addColorStop(0, 'rgba(255,250,235,1)');
  sun.addColorStop(0.18, 'rgba(255,242,205,0.9)');
  sun.addColorStop(1, 'rgba(255,238,200,0)');
  g.fillStyle = sun;
  g.fillRect(0, 0, W, H);
  const tex = new THREE.CanvasTexture(c);
  tex.mapping = THREE.EquirectangularReflectionMapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  const pmrem = new THREE.PMREMGenerator(renderer);
  _envTex = pmrem.fromEquirectangular(tex).texture;
  pmrem.dispose();
  tex.dispose();
  return _envTex;
}

// ---------- environment build ----------
export class Environment {
  constructor(scene, level, renderer) {
    this.scene = scene;
    this.level = level;
    this.group = new THREE.Group();
    scene.add(this.group);
    this.t = 0;
    scene.environment = ensureEnvironment(renderer);
    scene.environmentIntensity = 0.55;
    this.buildSky();
    this.buildLights();
    this.buildTerrain();
    this.buildRoads();
    this.buildWater();
    this.buildVegetation();
    this.buildBlueprint();
    scene.fog = new THREE.Fog(0xbccbd6, 210, 950);
  }

  dispose() {
    this.scene.remove(this.group);
    this.group.traverse(o => {
      if (o.geometry) o.geometry.dispose();
      if (o.material && o !== this.sky) (Array.isArray(o.material) ? o.material : [o.material]).forEach(m => m.dispose());
    });
  }

  buildSky() {
    this.sky = new Sky();
    this.sky.scale.setScalar(2000);
    const u = this.sky.material.uniforms;
    u.turbidity.value = 4.0;
    u.rayleigh.value = 1.15;
    u.mieCoefficient.value = 0.004;
    u.mieDirectionalG.value = 0.86;
    u.sunPosition.value.copy(SUN_DIR);
    this.group.add(this.sky);
  }

  buildLights() {
    const hemi = new THREE.HemisphereLight(0xbfd8f0, 0x6b5b44, 0.35);
    this.group.add(hemi);
    const sun = new THREE.DirectionalLight(0xfff0da, 3.0);
    const cx = (this.level.gap.x0 + this.level.gap.x1) / 2;
    sun.position.set(cx + SUN_DIR.x * 120, SUN_DIR.y * 120, SUN_DIR.z * 120);
    sun.target.position.set(cx, 0, 0);
    sun.castShadow = true;
    sun.shadow.mapSize.set(4096, 4096);
    const S = 70;
    Object.assign(sun.shadow.camera, { left: -S, right: S, top: S, bottom: -S, near: 20, far: 320 });
    sun.shadow.bias = -0.00012;
    sun.shadow.normalBias = 0.025;
    sun.shadow.radius = 4;
    this.group.add(sun, sun.target);
    this.sun = sun;
  }

  buildTerrain() {
    const lv = this.level;
    const x0 = lv.spawnX - 45, x1 = lv.gap.x1 + 70;
    const z0 = -80, z1 = 80;
    const nx = 230, nz = 130;
    const geo = new THREE.PlaneGeometry(x1 - x0, z1 - z0, nx, nz);
    geo.rotateX(-Math.PI / 2);
    geo.translate((x0 + x1) / 2, 0, (z0 + z1) / 2);
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), z = pos.getZ(i);
      pos.setY(i, terrainHeight(lv, x, z));
    }
    geo.computeVertexNormals();
    const colors = new Float32Array(pos.count * 3);
    const nrm = geo.attributes.normal;
    const grass = new THREE.Color(0x4f7338), grass2 = new THREE.Color(0x6d8c49);
    const grassDry = new THREE.Color(0x8a8a4e);
    const rock = new THREE.Color(0x6d655b), rock2 = new THREE.Color(0x7e766a);
    const shore = new THREE.Color(0x8a7c60);
    const shoulder = new THREE.Color(0x5b5347);
    const c = new THREE.Color();
    const waterY = lv.waterY ?? -1e9;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
      const ny = nrm.getY(i);
      const g = grass.clone()
        .lerp(grass2, clamp01(fbm(x * 0.2, z * 0.2) * 0.5 + 0.5))
        .lerp(grassDry, clamp01(fbm(x * 0.06 + 40, z * 0.06) * 0.5 + 0.2) * 0.5);
      const r = rock.clone().lerp(rock2, clamp01(fbm(x * 0.5, y * 0.5) * 0.5 + 0.5));
      c.copy(r).lerp(g, sstep(0.55, 0.82, ny));
      if (y < waterY + 0.9) c.lerp(shore, sstep(waterY + 0.9, waterY + 0.2, y));
      const onPlateau = x < lv.gap.x0 - 0.5 || x > lv.gap.x1 + 0.5;
      if (onPlateau && Math.abs(y - lv.groundY(x)) < 1.2 && Math.abs(z) < 3.6 && Math.abs(z) > 2.4) {
        c.lerp(shoulder, 0.6); // gravel shoulder beside the painted road ribbon
      }
      colors[i * 3] = c.r; colors[i * 3 + 1] = c.g; colors[i * 3 + 2] = c.b;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    const mat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.97,
      metalness: 0,
      map: makeGroundDetail(),
      normalMap: makeGroundNormal(),
      normalScale: new THREE.Vector2(0.5, 0.5),
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.receiveShadow = true;
    mesh.castShadow = true;
    this.group.add(mesh);
    this.terrainMesh = mesh;
  }

  // asphalt ribbons conforming to the terrain on both approaches
  buildRoads() {
    const lv = this.level;
    const mkRibbon = (xa, xb) => {
      const segs = Math.max(8, Math.round((xb - xa) * 2));
      const geo = new THREE.PlaneGeometry(xb - xa, 4.9, segs, 1);
      geo.rotateX(-Math.PI / 2);
      geo.translate((xa + xb) / 2, 0, 0);
      const pos = geo.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        pos.setY(i, lv.groundY(pos.getX(i)) + 0.045);
      }
      geo.computeVertexNormals();
      const tex = makeAsphaltTexture();
      tex.repeat.set((xb - xa) / 3.4, 1);
      const nrm = makeAsphaltNormal();
      nrm.repeat.copy(tex.repeat);
      const mat = new THREE.MeshStandardMaterial({
        map: tex, normalMap: nrm, normalScale: new THREE.Vector2(0.5, 0.5),
        roughness: 0.94, polygonOffset: true, polygonOffsetFactor: -1,
      });
      const m = new THREE.Mesh(geo, mat);
      m.receiveShadow = true;
      this.group.add(m);
    };
    mkRibbon(lv.spawnX - 44, lv.gap.x0 + 0.05);
    mkRibbon(lv.gap.x1 - 0.05, lv.gap.x1 + 69);
  }

  buildWater() {
    const lv = this.level;
    if (lv.waterY == null) return;
    const x0 = lv.spawnX - 45, x1 = lv.gap.x1 + 70;
    const geo = new THREE.PlaneGeometry(x1 - x0, 160);
    this.water = new Water(geo, {
      textureWidth: 512,
      textureHeight: 512,
      waterNormals: makeWaterNormals(),
      sunDirection: SUN_DIR.clone(),
      sunColor: 0xfff0da,
      waterColor: 0x0c3a46,
      distortionScale: 2.4,
      fog: true,
    });
    this.water.rotation.x = -Math.PI / 2;
    this.water.position.set((x0 + x1) / 2, lv.waterY, 0);
    this.group.add(this.water);
  }

  buildVegetation() {
    const lv = this.level;
    const x0 = lv.spawnX - 40, x1 = lv.gap.x1 + 62;
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
    const col = new THREE.Color();

    // pines: trunk + 3 stacked cones, per-instance hue variation + lean
    const trunkGeo = new THREE.CylinderGeometry(0.13, 0.24, 1.6, 7);
    const c1 = new THREE.ConeGeometry(1.25, 2.6, 8);
    const c2 = new THREE.ConeGeometry(0.95, 2.2, 8);
    const c3 = new THREE.ConeGeometry(0.62, 1.7, 8);
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x53381f, roughness: 1 });
    const leafMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95 });
    const NP = 150;
    const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, NP);
    const cones1 = new THREE.InstancedMesh(c1, leafMat, NP);
    const cones2 = new THREE.InstancedMesh(c2, leafMat, NP);
    const cones3 = new THREE.InstancedMesh(c3, leafMat, NP);
    const pineParts = [trunks, cones1, cones2, cones3];
    pineParts.forEach(m => { m.castShadow = true; m.receiveShadow = true; });

    // deciduous: trunk + 2-3 icosa blobs
    const blobGeo = new THREE.IcosahedronGeometry(1, 1);
    const ND = 70;
    const dTrunks = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.16, 0.26, 2.2, 7), trunkMat, ND);
    const dBlobs = new THREE.InstancedMesh(blobGeo, leafMat.clone(), ND * 2);
    dTrunks.castShadow = dBlobs.castShadow = true;
    dBlobs.receiveShadow = true;

    let p = 0, db = 0, dt = 0, guard = 0;
    while ((p < NP || dt < ND) && guard++ < 6000) {
      const x = x0 + Math.random() * (x1 - x0);
      const z = (Math.random() < 0.5 ? -1 : 1) * (6.5 + Math.random() * 56);
      const y = terrainHeight(lv, x, z);
      if (lv.waterY != null && y < lv.waterY + 1.3) continue;
      const dy = Math.abs(terrainHeight(lv, x + 1, z) - y) + Math.abs(terrainHeight(lv, x, z + 1) - y);
      if (dy > 1.15) continue;
      const s = 0.8 + Math.random() * 1.6;
      e.set((Math.random() - 0.5) * 0.09, Math.random() * Math.PI * 2, (Math.random() - 0.5) * 0.09);
      q.setFromEuler(e);
      if (p < NP && Math.random() < 0.72) {
        m4.compose(new THREE.Vector3(x, y + 0.7 * s, z), q, new THREE.Vector3(s, s, s));
        trunks.setMatrixAt(p, m4);
        col.setHSL(0.33 + (Math.random() - 0.5) * 0.05, 0.42 + Math.random() * 0.18, 0.22 + Math.random() * 0.1);
        [[c1, 2.5], [c2, 4.1], [c3, 5.5]].forEach(([g, h], k) => {
          m4.compose(new THREE.Vector3(x, y + h * s, z), q, new THREE.Vector3(s, s, s));
          pineParts[k + 1].setMatrixAt(p, m4);
          pineParts[k + 1].setColorAt(p, col);
        });
        p++;
      } else if (dt < ND) {
        m4.compose(new THREE.Vector3(x, y + 1.0 * s, z), q, new THREE.Vector3(s, s, s));
        dTrunks.setMatrixAt(dt, m4);
        col.setHSL(0.26 + Math.random() * 0.07, 0.45, 0.26 + Math.random() * 0.1);
        for (let k = 0; k < 2; k++) {
          const bs = s * (1.1 + Math.random() * 0.5);
          m4.compose(
            new THREE.Vector3(x + (Math.random() - 0.5) * s, y + (2.4 + k * 0.9) * s, z + (Math.random() - 0.5) * s),
            q, new THREE.Vector3(bs * 1.2, bs * 0.9, bs * 1.2));
          dBlobs.setMatrixAt(db, m4);
          dBlobs.setColorAt(db, col);
          db++;
        }
        dt++;
      }
    }
    pineParts.forEach(m => { m.count = p; m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true; });
    dTrunks.count = dt; dBlobs.count = db;
    dTrunks.instanceMatrix.needsUpdate = dBlobs.instanceMatrix.needsUpdate = true;
    if (dBlobs.instanceColor) dBlobs.instanceColor.needsUpdate = true;
    this.group.add(trunks, cones1, cones2, cones3, dTrunks, dBlobs);

    // boulders
    const rockGeo = new THREE.DodecahedronGeometry(1, 1);
    const rockMat = new THREE.MeshStandardMaterial({ color: 0x6f675c, roughness: 0.95, flatShading: true });
    for (let i = 0; i < 20; i++) {
      const x = x0 + Math.random() * (x1 - x0);
      const z = (Math.random() < 0.5 ? -1 : 1) * (5 + Math.random() * 52);
      const y = terrainHeight(lv, x, z);
      const r = new THREE.Mesh(rockGeo, rockMat);
      const s = 0.35 + Math.random() * 1.4;
      r.scale.set(s * (0.8 + Math.random() * 0.6), s * 0.7, s);
      r.position.set(x, y + s * 0.22, z);
      r.rotation.set(Math.random(), Math.random() * 3, Math.random());
      r.castShadow = r.receiveShadow = true;
      this.group.add(r);
    }
  }

  buildBlueprint() {
    const lv = this.level;
    const a = lv.buildArea;
    const g = new THREE.Group();
    const verts = [], vertsMajor = [];
    for (let x = Math.ceil(a.x0); x <= a.x1; x++) {
      (x % 5 === 0 ? vertsMajor : verts).push(x, a.y0, 0, x, a.y1, 0);
    }
    for (let y = Math.ceil(a.y0); y <= a.y1; y++) {
      (y % 5 === 0 ? vertsMajor : verts).push(a.x0, y, 0, a.x1, y, 0);
    }
    const mk = (arr, op) => {
      const ge = new THREE.BufferGeometry();
      ge.setAttribute('position', new THREE.Float32BufferAttribute(arr, 3));
      return new THREE.LineSegments(ge, new THREE.LineBasicMaterial({
        color: 0x6fd4ff, transparent: true, opacity: op, depthWrite: false,
      }));
    };
    g.add(mk(verts, 0.10), mk(vertsMajor, 0.22));
    const bGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(a.x0, a.y0, 0), new THREE.Vector3(a.x1, a.y0, 0),
      new THREE.Vector3(a.x1, a.y1, 0), new THREE.Vector3(a.x0, a.y1, 0),
      new THREE.Vector3(a.x0, a.y0, 0),
    ]);
    g.add(new THREE.Line(bGeo, new THREE.LineBasicMaterial({ color: 0x6fd4ff, transparent: true, opacity: 0.5 })));
    g.position.z = -1.9;
    this.blueprint = g;
    this.group.add(g);

    this.anchorMarkers = [];
    const ringGeo = new THREE.RingGeometry(0.3, 0.5, 24);
    const ringMat = new THREE.MeshBasicMaterial({ color: 0xffc24d, transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false });
    for (const an of lv.anchors) {
      const ring = new THREE.Mesh(ringGeo, ringMat);
      ring.position.set(an.x, an.y, 2.0);
      this.anchorMarkers.push(ring);
      this.group.add(ring);
      const ring2 = ring.clone();
      ring2.position.z = -2.0;
      this.anchorMarkers.push(ring2);
      this.group.add(ring2);
    }
  }

  setBuildMode(on) {
    this.blueprint.visible = on;
    for (const m of this.anchorMarkers) m.visible = on;
  }

  update(dt) {
    this.t += dt;
    if (this.water) {
      this.water.material.uniforms.time.value += dt * 0.5;
      this.water.position.y = this.level.waterY + Math.sin(this.t * 0.7) * 0.04;
    }
    const s = 1 + Math.sin(this.t * 3.2) * 0.12;
    for (const m of this.anchorMarkers ?? []) if (m.visible) m.scale.set(s, s, 1);
  }
}
