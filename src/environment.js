// 3D environment: sky, lighting, terrain generated from the level's side
// profile, water, vegetation, clouds, and the build-mode blueprint grid.

import * as THREE from 'three';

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
function canvasTex(size, draw, repX = 1, repY = 1) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  draw(c.getContext('2d'), size);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repX, repY);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

export function makeAsphaltTexture() {
  return canvasTex(256, (g, s) => {
    g.fillStyle = '#3a3a40';
    g.fillRect(0, 0, s, s);
    for (let i = 0; i < 2600; i++) {
      const v = 45 + Math.random() * 40;
      g.fillStyle = `rgba(${v},${v},${v + 6},${0.25 + Math.random() * 0.3})`;
      g.fillRect(Math.random() * s, Math.random() * s, 1.6, 1.6);
    }
    // center dashes
    g.fillStyle = '#d8c052';
    for (let x = 8; x < s; x += 44) g.fillRect(x, s / 2 - 3, 24, 6);
    // edge lines
    g.fillStyle = 'rgba(225,225,225,0.85)';
    g.fillRect(0, 12, s, 4);
    g.fillRect(0, s - 16, s, 4);
  });
}

export function makeWoodTexture() {
  return canvasTex(256, (g, s) => {
    g.fillStyle = '#8a5a2b';
    g.fillRect(0, 0, s, s);
    for (let y = 0; y < s; y += 4) {
      const v = Math.sin(y * 0.45) * 14 + fbm(y * 0.12, 3) * 18;
      g.fillStyle = `rgba(${96 + v | 0},${58 + v * 0.6 | 0},${26},0.55)`;
      g.fillRect(0, y, s, 3);
    }
    g.strokeStyle = 'rgba(60,35,12,0.6)';
    for (let i = 0; i < 9; i++) {
      g.lineWidth = 1 + Math.random() * 1.6;
      const y = Math.random() * s;
      g.beginPath(); g.moveTo(0, y);
      g.bezierCurveTo(s * 0.3, y + 9, s * 0.6, y - 9, s, y + 4);
      g.stroke();
    }
  });
}

export function makeConcreteTexture() {
  return canvasTex(256, (g, s) => {
    g.fillStyle = '#a8a49c';
    g.fillRect(0, 0, s, s);
    for (let i = 0; i < 2000; i++) {
      const v = 140 + Math.random() * 50;
      g.fillStyle = `rgba(${v},${v - 3},${v - 8},0.3)`;
      g.fillRect(Math.random() * s, Math.random() * s, 2, 2);
    }
    g.strokeStyle = 'rgba(80,78,72,0.35)';
    g.lineWidth = 2;
    g.strokeRect(4, 4, s - 8, s - 8);
  });
}

// ---------- sky dome ----------
function makeSky() {
  const geo = new THREE.SphereGeometry(900, 24, 12);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      top: { value: new THREE.Color(0x3f7fc4) },
      mid: { value: new THREE.Color(0x9cc4e4) },
      bot: { value: new THREE.Color(0xe8e0cf) },
    },
    vertexShader: `varying vec3 vP; void main(){ vP=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);} `,
    fragmentShader: `
      uniform vec3 top; uniform vec3 mid; uniform vec3 bot; varying vec3 vP;
      void main(){
        float h = normalize(vP).y;
        vec3 c = h > 0.12 ? mix(mid, top, smoothstep(0.12, 0.65, h))
                          : mix(bot, mid, smoothstep(-0.08, 0.12, h));
        gl_FragColor = vec4(c, 1.0);
      }`,
  });
  return new THREE.Mesh(geo, mat);
}

// ---------- environment build ----------
export class Environment {
  constructor(scene, level) {
    this.scene = scene;
    this.level = level;
    this.group = new THREE.Group();
    scene.add(this.group);
    this.t = 0;
    this.buildLights();
    this.buildTerrain();
    this.buildWater();
    this.buildVegetation();
    this.buildClouds();
    this.buildBlueprint();
    this.group.add(makeSky());
    scene.fog = new THREE.Fog(0xc3d4df, 130, 650);
  }

  dispose() {
    this.scene.remove(this.group);
    this.group.traverse(o => {
      if (o.geometry) o.geometry.dispose();
      if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach(m => m.dispose());
    });
  }

  buildLights() {
    const hemi = new THREE.HemisphereLight(0xbfd8f0, 0x6b5b44, 0.85);
    this.group.add(hemi);
    const sun = new THREE.DirectionalLight(0xfff2dc, 2.4);
    const cx = (this.level.gap.x0 + this.level.gap.x1) / 2;
    sun.position.set(cx + 55, 75, 45);
    sun.target.position.set(cx, 0, 0);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    const S = 65;
    Object.assign(sun.shadow.camera, { left: -S, right: S, top: S, bottom: -S, near: 10, far: 260 });
    sun.shadow.bias = -0.0006;
    sun.shadow.normalBias = 0.02;
    this.group.add(sun, sun.target);
    this.sun = sun;
  }

  buildTerrain() {
    const lv = this.level;
    const x0 = lv.spawnX - 45, x1 = lv.gap.x1 + 70;
    const z0 = -80, z1 = 80;
    const nx = 170, nz = 100;
    const geo = new THREE.PlaneGeometry(x1 - x0, z1 - z0, nx, nz);
    geo.rotateX(-Math.PI / 2);
    geo.translate((x0 + x1) / 2, 0, (z0 + z1) / 2);
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), z = pos.getZ(i);
      pos.setY(i, terrainHeight(lv, x, z));
    }
    geo.computeVertexNormals();
    // vertex colors: grass / rock / shore, with the approach road painted in
    const colors = new Float32Array(pos.count * 3);
    const nrm = geo.attributes.normal;
    const grass = new THREE.Color(0x55793c), grass2 = new THREE.Color(0x6c8a48);
    const rock = new THREE.Color(0x71685d), shore = new THREE.Color(0x8a7c60);
    const road = new THREE.Color(0x42424a), shoulder = new THREE.Color(0x5b5347);
    const c = new THREE.Color();
    const waterY = lv.waterY ?? -1e9;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
      const ny = nrm.getY(i);
      const g = grass.clone().lerp(grass2, clamp01(fbm(x * 0.2, z * 0.2) * 0.5 + 0.5));
      c.copy(rock).lerp(g, sstep(0.55, 0.82, ny));
      if (y < waterY + 0.9) c.lerp(shore, sstep(waterY + 0.9, waterY + 0.2, y));
      const onPlateau = x < lv.gap.x0 - 0.5 || x > lv.gap.x1 + 0.5;
      if (onPlateau && Math.abs(y - lv.groundY(x)) < 1.2) {
        const az = Math.abs(z);
        if (az < 2.4) c.copy(road);
        else if (az < 3.4) c.lerp(shoulder, 0.7);
      }
      colors[i * 3] = c.r; colors[i * 3 + 1] = c.g; colors[i * 3 + 2] = c.b;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.96, metalness: 0 });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.receiveShadow = true;
    mesh.castShadow = true;
    this.group.add(mesh);
    this.terrainMesh = mesh;
  }

  buildWater() {
    const lv = this.level;
    if (lv.waterY == null) return;
    const x0 = lv.spawnX - 45, x1 = lv.gap.x1 + 70;
    const geo = new THREE.PlaneGeometry(x1 - x0, 160, 1, 1);
    geo.rotateX(-Math.PI / 2);
    const bump = canvasTex(128, (g, s) => {
      for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) {
        const v = 118 + fbm(x * 0.11, y * 0.11) * 70;
        g.fillStyle = `rgb(${v | 0},${v | 0},${v | 0})`;
        g.fillRect(x, y, 1, 1);
      }
    }, 14, 14);
    bump.colorSpace = THREE.NoColorSpace;
    const mat = new THREE.MeshStandardMaterial({
      color: 0x1f5a73, transparent: true, opacity: 0.86,
      roughness: 0.15, metalness: 0.55, bumpMap: bump, bumpScale: 1.2,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set((x0 + x1) / 2, lv.waterY, 0);
    mesh.receiveShadow = true;
    this.group.add(mesh);
    this.water = mesh;
    this.waterBump = bump;
  }

  buildVegetation() {
    const lv = this.level;
    const trunkGeo = new THREE.CylinderGeometry(0.14, 0.22, 1.4, 6);
    const coneGeo = new THREE.ConeGeometry(1.1, 2.6, 7);
    const cone2Geo = new THREE.ConeGeometry(0.8, 2.0, 7);
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x5d4226, roughness: 1 });
    const leafMat = new THREE.MeshStandardMaterial({ color: 0x39602f, roughness: 1 });
    const leafMat2 = new THREE.MeshStandardMaterial({ color: 0x46763a, roughness: 1 });
    const N = 90;
    const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, N);
    const cones = new THREE.InstancedMesh(coneGeo, leafMat, N);
    const cones2 = new THREE.InstancedMesh(cone2Geo, leafMat2, N);
    [trunks, cones, cones2].forEach(m => { m.castShadow = true; m.count = 0; });
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
    const x0 = lv.spawnX - 40, x1 = lv.gap.x1 + 62;
    let placed = 0;
    let guard = 0;
    while (placed < N && guard++ < 3000) {
      const x = x0 + Math.random() * (x1 - x0);
      const z = (Math.random() < 0.5 ? -1 : 1) * (6.5 + Math.random() * 55);
      const y = terrainHeight(lv, x, z);
      if (lv.waterY != null && y < lv.waterY + 1.4) continue;
      // slope check
      const dy = Math.abs(terrainHeight(lv, x + 1, z) - y) + Math.abs(terrainHeight(lv, x, z + 1) - y);
      if (dy > 1.1) continue;
      const s = 0.8 + Math.random() * 1.5;
      e.set(0, Math.random() * Math.PI * 2, 0);
      q.setFromEuler(e);
      m4.compose(new THREE.Vector3(x, y + 0.6 * s, z), q, new THREE.Vector3(s, s, s));
      trunks.setMatrixAt(placed, m4);
      m4.compose(new THREE.Vector3(x, y + (1.3 + 1.3) * s, z), q, new THREE.Vector3(s, s, s));
      cones.setMatrixAt(placed, m4);
      m4.compose(new THREE.Vector3(x, y + (1.3 + 2.6) * s, z), q, new THREE.Vector3(s, s, s));
      cones2.setMatrixAt(placed, m4);
      placed++;
    }
    [trunks, cones, cones2].forEach(m => { m.count = placed; m.instanceMatrix.needsUpdate = true; });
    this.group.add(trunks, cones, cones2);

    // a few boulders
    const rockGeo = new THREE.DodecahedronGeometry(1, 0);
    const rockMat = new THREE.MeshStandardMaterial({ color: 0x6f675c, roughness: 1, flatShading: true });
    for (let i = 0; i < 14; i++) {
      const x = x0 + Math.random() * (x1 - x0);
      const z = (Math.random() < 0.5 ? -1 : 1) * (5 + Math.random() * 50);
      const y = terrainHeight(lv, x, z);
      const r = new THREE.Mesh(rockGeo, rockMat);
      const s = 0.4 + Math.random() * 1.3;
      r.scale.set(s * (0.8 + Math.random() * 0.6), s * 0.7, s);
      r.position.set(x, y + s * 0.25, z);
      r.rotation.set(Math.random(), Math.random() * 3, Math.random());
      r.castShadow = true;
      this.group.add(r);
    }
  }

  buildClouds() {
    const mat = new THREE.MeshBasicMaterial({ color: 0xf2f6fa, transparent: true, opacity: 0.88, fog: false });
    const sph = new THREE.SphereGeometry(1, 10, 8);
    this.clouds = [];
    for (let i = 0; i < 7; i++) {
      const g = new THREE.Group();
      const n = 3 + (Math.random() * 4 | 0);
      for (let j = 0; j < n; j++) {
        const m = new THREE.Mesh(sph, mat);
        const s = 6 + Math.random() * 9;
        m.scale.set(s * (1 + Math.random()), s * 0.45, s);
        m.position.set(j * 8 - n * 4 + Math.random() * 5, Math.random() * 3, Math.random() * 6);
        g.add(m);
      }
      g.position.set(-150 + Math.random() * 320, 70 + Math.random() * 50, -120 - Math.random() * 160);
      this.group.add(g);
      this.clouds.push({ g, v: 0.4 + Math.random() * 0.8 });
    }
  }

  buildBlueprint() {
    const lv = this.level;
    const a = lv.buildArea;
    const g = new THREE.Group();
    // grid lines every 1m (brighter every 5m)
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
    // boundary
    const bGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(a.x0, a.y0, 0), new THREE.Vector3(a.x1, a.y0, 0),
      new THREE.Vector3(a.x1, a.y1, 0), new THREE.Vector3(a.x0, a.y1, 0),
      new THREE.Vector3(a.x0, a.y0, 0),
    ]);
    g.add(new THREE.Line(bGeo, new THREE.LineBasicMaterial({ color: 0x6fd4ff, transparent: true, opacity: 0.5 })));
    g.position.z = -1.9;
    this.blueprint = g;
    this.group.add(g);

    // anchor markers (pulsing rings at z = 0 plane)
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
      this.waterBump.offset.x += dt * 0.018;
      this.waterBump.offset.y += dt * 0.011;
      this.water.position.y = this.level.waterY + Math.sin(this.t * 0.7) * 0.05;
    }
    for (const c of this.clouds ?? []) {
      c.g.position.x += c.v * dt;
      if (c.g.position.x > 260) c.g.position.x = -260;
    }
    const s = 1 + Math.sin(this.t * 3.2) * 0.12;
    for (const m of this.anchorMarkers ?? []) if (m.visible) m.scale.set(s, s, 1);
  }
}
