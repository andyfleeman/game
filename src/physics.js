// Verlet / position-based structural truss simulator.
// Pure JS (no rendering deps) so it can run headless in Node for tests.
//
// The structure lives in the X/Y plane (X along the bridge, Y up). The 3D
// renderer extrudes it in Z. Members are distance constraints between point
// masses; strain beyond a material's limit snaps the member into two
// dangling stubs, which keep simulating as debris.

const DEFAULTS = {
  gravity: 9.81,
  substeps: 8,
  iterations: 12,
  damping: 0.9985, // per-substep velocity retention
  waterDrag: 0.93,
};

let NEXT_ID = 1;

export class Sim {
  constructor(opts = {}) {
    this.opts = { ...DEFAULTS, ...opts };
    this.groundY = opts.groundY || (() => -1e9); // y of terrain at x
    this.waterY = opts.waterY ?? -1e9;
    this.nodes = [];
    this.beams = [];
    this.wheels = [];
    this.time = 0;
    this.settleTime = opts.settleTime ?? 1.2; // extra damping before vehicles run
    this.onBreak = null; // cb(beam, stubA, stubB)
    this.onSplash = null; // cb(node)
    this.maxStressSeen = 0;
    this.brokenCount = 0;
  }

  addNode(x, y, opts = {}) {
    const n = {
      id: NEXT_ID++,
      x, y, px: x, py: y,
      ax: 0, ay: 0,
      baseMass: opts.baseMass ?? 0,
      mass: 1, invMass: 1,
      pinned: !!opts.pinned,
      r: opts.r ?? 0.12,
      vehicle: !!opts.vehicle,
      debris: !!opts.debris,
      splashed: false,
      dead: false,
    };
    this.nodes.push(n);
    return n;
  }

  addBeam(a, b, mat, opts = {}) {
    const rest = opts.rest ?? Math.hypot(b.x - a.x, b.y - a.y);
    const beam = {
      id: NEXT_ID++,
      a, b, mat,
      rest,
      thick: opts.thick ?? (mat.drivable ? 0.16 : 0.12),
      stress: 0,        // signed force / capacity, + tension, - compression
      stressSmooth: 0,
      lambda: 0,        // XPBD accumulated impulse (per substep)
      force: 0,         // smoothed axial force estimate (kN)
      // XPBD compliance: rest / EA (axial stiffness in kN)
      compliance: rest / (opts.ea ?? mat.ea),
      broken: false,
      vehicle: !!opts.vehicle,
      debris: !!opts.debris,
      noCollide: !!opts.noCollide,
      unbreakable: !!opts.unbreakable,
      life: opts.life ?? Infinity,
      halfMass: 0,
    };
    this.beams.push(beam);
    return beam;
  }

  addWheel(node, radius, opts = {}) {
    const w = {
      node,
      radius,
      targetSpeed: 0,
      driveAccel: opts.driveAccel ?? 12,
      freeRoll: !!opts.freeRoll,
      brake: false,
      contact: false,
      tx: 1, ty: 0, // contact tangent (points roughly +x)
      spin: 0,      // accumulated rotation for rendering
    };
    node.r = radius;
    this.wheels.push(w);
    return w;
  }

  recomputeMasses() {
    for (const n of this.nodes) n.mass = n.baseMass;
    for (const b of this.beams) {
      if (b.broken) continue;
      b.halfMass = (b.mat.density * b.rest) / 2;
      b.a.mass += b.halfMass;
      b.b.mass += b.halfMass;
    }
    for (const n of this.nodes) {
      n.mass = Math.max(n.mass, 0.04);
      n.invMass = n.pinned ? 0 : 1 / n.mass;
    }
  }

  nodeVel(n, dt) {
    return { vx: (n.x - n.px) / dt, vy: (n.y - n.py) / dt };
  }

  step(frameDt, timeScale = 1) {
    const { substeps, iterations, gravity } = this.opts;
    const dt = (frameDt * timeScale) / substeps;
    if (dt <= 0) return;
    for (let s = 0; s < substeps; s++) {
      this.time += dt;
      this.integrate(dt);
      for (const b of this.beams) b.lambda = 0;
      for (let it = 0; it < iterations; it++) {
        this.solveBeams(dt);
        this.solveWheelsVsBeams(it === iterations - 1, dt);
        this.solveTerrain(dt, it === iterations - 1);
      }
      this.applyDrive(dt);
      this.checkBreaks(dt);
    }
    // smooth stress for rendering
    for (const b of this.beams) {
      if (b.broken) continue;
      b.stressSmooth += (b.stress - b.stressSmooth) * 0.25;
      const a = Math.abs(b.stress);
      if (!b.vehicle && !b.debris && a > this.maxStressSeen) this.maxStressSeen = a;
    }
    // expire debris
    for (const b of this.beams) {
      if (b.life !== Infinity) {
        b.life -= frameDt * timeScale;
        if (b.life <= 0 && !b.broken) {
          b.broken = true;
          b.a.dead = b.a.debris;
          b.b.dead = b.b.debris;
        }
      }
    }
  }

  integrate(dt) {
    const g = this.opts.gravity;
    const settling = this.time < this.settleTime;
    const damp = settling ? 0.965 : this.opts.damping;
    for (const n of this.nodes) {
      if (n.pinned || n.dead) continue;
      let vx = (n.x - n.px) * damp;
      let vy = (n.y - n.py) * damp;
      if (n.y < this.waterY) {
        vx *= this.opts.waterDrag;
        vy *= this.opts.waterDrag;
        if (!n.splashed) {
          n.splashed = true;
          if (this.onSplash) this.onSplash(n);
        }
      }
      // clamp runaway velocity (explosion guard)
      const sp2 = vx * vx + vy * vy;
      const max = 1.0; // m per substep
      if (sp2 > max * max) {
        const k = max / Math.sqrt(sp2);
        vx *= k; vy *= k;
      }
      n.px = n.x; n.py = n.y;
      n.x += vx + n.ax * dt * dt;
      n.y += vy + (n.ay - g) * dt * dt;
      n.ax = 0; n.ay = 0;
    }
  }

  // XPBD distance constraints: lambda converges to the true constraint
  // impulse, so member force = lambda / dt² regardless of iteration count.
  solveBeams(dt) {
    const dt2 = dt * dt;
    for (const b of this.beams) {
      if (b.broken) continue;
      const { a, b: c } = b;
      const dx = c.x - a.x, dy = c.y - a.y;
      const d = Math.hypot(dx, dy);
      if (d < 1e-9) continue;
      const C = d - b.rest;
      if (b.mat.tensionOnly && C < 0 && b.lambda <= 0) { b.lambda = 0; continue; }
      const wA = a.invMass, wB = c.invMass;
      const wSum = wA + wB;
      if (wSum === 0) continue;
      const alpha = b.compliance / dt2;
      let dl = (C - alpha * b.lambda) / (wSum + alpha);
      if (b.mat.tensionOnly && b.lambda + dl < 0) dl = -b.lambda; // cables can't push
      b.lambda += dl;
      const nx = dx / d, ny = dy / d;
      a.x += nx * dl * wA; a.y += ny * dl * wA;
      c.x -= nx * dl * wB; c.y -= ny * dl * wB;
    }
  }

  // wheel circles vs drivable beam segments
  solveWheelsVsBeams(recordContact, dt) {
    for (const w of this.wheels) {
      const n = w.node;
      if (n.dead) continue;
      if (recordContact) w.contact = false;
      for (const b of this.beams) {
        if (b.broken || !b.mat.drivable || b.vehicle || b.debris || b.noCollide) continue;
        const a = b.a, c = b.b;
        // cheap AABB reject
        const pad = w.radius + b.thick + 0.5;
        if (n.x < Math.min(a.x, c.x) - pad || n.x > Math.max(a.x, c.x) + pad) continue;
        if (n.y < Math.min(a.y, c.y) - pad || n.y > Math.max(a.y, c.y) + pad) continue;
        const abx = c.x - a.x, aby = c.y - a.y;
        const len2 = abx * abx + aby * aby;
        if (len2 < 1e-9) continue;
        let t = ((n.x - a.x) * abx + (n.y - a.y) * aby) / len2;
        t = Math.max(0, Math.min(1, t));
        const cx = a.x + abx * t, cy = a.y + aby * t;
        let nx = n.x - cx, ny = n.y - cy;
        let d = Math.hypot(nx, ny);
        const minD = w.radius + b.thick;
        if (d >= minD + 0.03) continue; // tolerance band so resolved contacts still register
        if (d < 1e-6) { nx = 0; ny = 1; d = 1e-6; } else { nx /= d; ny /= d; }
        const pen = Math.max(0, minD - d);
        const wInv = n.invMass;
        const segInv = a.invMass * (1 - t) * (1 - t) + c.invMass * t * t;
        const total = wInv + segInv;
        if (total === 0) continue;
        // push wheel out, push beam down (load transfer)
        const wPush = pen * (wInv / total);
        n.x += nx * wPush;
        n.y += ny * wPush;
        // partially inelastic for the wheel (kills rumble/launch off kinks)
        n.px += nx * wPush * 0.6;
        n.py += ny * wPush * 0.6;
        const segShare = pen * (segInv > 0 ? (segInv / total) : 0);
        if (segInv > 0) {
          const kA = a.invMass * (1 - t), kB = c.invMass * t;
          const kSum = kA + kB || 1;
          a.x -= nx * segShare * (kA / kSum); a.y -= ny * segShare * (kA / kSum);
          c.x -= nx * segShare * (kB / kSum); c.y -= ny * segShare * (kB / kSum);
        }
        if (recordContact) {
          w.contact = true;
          // tangent pointing in +x direction of travel
          let tx = -ny, ty = nx;
          if (tx < 0) { tx = -tx; ty = -ty; }
          w.tx = tx; w.ty = ty;
          // light rolling resistance (drive/brake traction lives in applyDrive)
          const relX = (n.x - n.px) - ((a.x - a.px) * (1 - t) + (c.x - c.px) * t);
          const relY = (n.y - n.py) - ((a.y - a.py) * (1 - t) + (c.y - c.py) * t);
          const slip = relX * tx + relY * ty;
          n.x -= tx * slip * 0.006;
          n.y -= ty * slip * 0.006;
        }
      }
    }
  }

  solveTerrain(dt, recordContact) {
    const gY = this.groundY;
    for (const n of this.nodes) {
      if (n.pinned || n.dead) continue;
      const gy = gY(n.x);
      const pen = gy - (n.y - n.r);
      if (pen > -0.03) { // tolerance band so resolved contacts still register
        // surface normal from slope
        const g2 = gY(n.x + 0.2);
        const sx = 0.2, sy = g2 - gy;
        const sl = Math.hypot(sx, sy);
        const nxn = -sy / sl, nyn = sx / sl;
        if (pen > 0) {
          // mostly-inelastic resolve: moving py too avoids huge velocity
          // injection when a fast wheel meets a terrain step
          n.y += pen;
          n.py += pen * 0.9;
        }
        if (recordContact) {
          const w = this.wheelOf(n);
          const vx = n.x - n.px;
          // rolling resistance for wheels, real friction for everything else
          n.px += vx * (w ? 0.004 : 0.5);
          if (w) {
            w.contact = true;
            let tx = nyn, ty = -nxn;
            if (tx < 0) { tx = -tx; ty = -ty; }
            w.tx = tx; w.ty = ty;
          }
        }
      }
    }
  }

  wheelOf(node) {
    for (const w of this.wheels) if (w.node === node) return w;
    return null;
  }

  applyDrive(dt) {
    for (const w of this.wheels) {
      const n = w.node;
      if (n.dead) continue;
      const vx = (n.x - n.px) / dt;
      const vy = (n.y - n.py) / dt;
      const v = vx * w.tx + vy * w.ty;
      w.spin += (v * dt) / w.radius;
      if (!w.contact || w.freeRoll) continue;
      const target = w.brake ? 0 : w.targetSpeed;
      const dv = target - v;
      // velocity controller doubles as traction: saturates at driveAccel
      const acc = Math.max(-w.driveAccel, Math.min(w.driveAccel, dv / dt * 0.5));
      n.x += w.tx * acc * dt * dt;
      n.y += w.ty * acc * dt * dt;
    }
  }

  checkBreaks(dt) {
    let anyBroke = false;
    // during the settle phase forces are transient (hangers engaging, sag
    // developing) — measure stress but don't fail members yet
    const canBreak = this.time >= this.settleTime;
    for (const b of this.beams) {
      if (b.broken || b.debris) continue;
      const wSum = b.a.invMass + b.b.invMass;
      if (wSum === 0) { b.stress = 0; continue; }
      // XPBD force recovery: F = lambda / dt²
      const f = b.lambda / (dt * dt);
      b.force += (f - b.force) * 0.35; // smooth out collision spikes
      let ratio;
      if (b.force >= 0) ratio = b.force / b.mat.maxTension;
      else ratio = b.mat.maxCompression === Infinity ? 0 : -b.force / b.mat.maxCompression;
      b.stress = b.force >= 0 ? ratio : -ratio;
      if (canBreak && ratio > 1 && !b.unbreakable && !b.vehicle) {
        this.breakBeam(b, dt);
        anyBroke = true;
        continue;
      }
      // gross-deformation fallback (solver couldn't hold it together at all)
      const d = Math.hypot(b.b.x - b.a.x, b.b.y - b.a.y);
      const strain = (d - b.rest) / b.rest;
      if (canBreak && !b.unbreakable && !b.vehicle && (strain > 0.18 || (strain < -0.18 && !b.mat.tensionOnly))) {
        this.breakBeam(b, dt);
        anyBroke = true;
      }
    }
    if (anyBroke) this.recomputeMasses();
  }

  breakBeam(b, dt) {
    b.broken = true;
    this.brokenCount++;
    // spawn two dangling stubs that keep hanging off the joints
    const mx = (b.a.x + b.b.x) / 2, my = (b.a.y + b.b.y) / 2;
    const mkStub = (anchor, otherX, otherY) => {
      const end = this.addNode(
        mx + (Math.random() - 0.5) * 0.05,
        my + (Math.random() - 0.5) * 0.05,
        { debris: true, baseMass: b.halfMass || 0.05, r: 0.1 }
      );
      // inherit velocity
      const vx = (anchor.x - anchor.px), vy = (anchor.y - anchor.py);
      end.px = end.x - vx - (Math.random() - 0.5) * 0.03;
      end.py = end.y - vy + Math.random() * 0.02;
      const stub = this.addBeam(anchor, end, b.mat, {
        rest: b.rest / 2,
        debris: true,
        noCollide: true,
        unbreakable: true,
        life: 9,
        ea: 600,
      });
      return stub;
    };
    const sA = b.a.debris ? null : mkStub(b.a);
    const sB = b.b.debris ? null : mkStub(b.b);
    if (this.onBreak) this.onBreak(b, sA, sB);
  }

  // remove fully-dead entries occasionally (cheap GC)
  compact() {
    this.beams = this.beams.filter(b => !(b.broken && b.debris) && !(b.broken && b.life !== Infinity));
    const used = new Set();
    for (const b of this.beams) if (!b.broken) { used.add(b.a); used.add(b.b); }
    for (const w of this.wheels) used.add(w.node);
    this.nodes = this.nodes.filter(n => used.has(n) || (!n.debris && !n.dead));
  }
}
