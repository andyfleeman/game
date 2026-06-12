// Vehicle simulation: rigid Verlet clusters with driven wheels.
// Dimensions, wheelbases, masses and wheel sizes follow real production
// vehicles. The semi is articulated: tractor and trailer are separate rigid
// clusters joined at a kingpin pivot, exactly like a real fifth wheel.
// Pure JS (the renderer builds meshes separately and follows these bodies).

export const VEHICLE_TYPES = {
  car: {
    id: 'car', name: 'Sedan', spec: 'mid-size sedan (Camry-class)',
    length: 4.88, width: 1.84, height: 1.44,
    wheelR: 0.34, wheelBase: 2.82, axleXs: [1.41, -1.41],
    mass: 1.59, speed: 5.5, body: 0x26517d,
  },
  pickup: {
    id: 'pickup', name: 'Pickup', spec: 'full-size pickup (F-150-class)',
    length: 5.89, width: 2.03, height: 1.96,
    wheelR: 0.42, wheelBase: 3.68, axleXs: [1.84, -1.84],
    mass: 2.45, speed: 4.6, body: 0x8f1f1f,
  },
  semi: {
    id: 'semi', name: 'Semi', spec: 'Class-8 tractor (Cascadia-class) + 28 ft van',
    length: 6.4, width: 2.59, height: 2.0, // frame-top height; cab is taller visually
    wheelR: 0.5, wheelBase: 4.2, axleXs: [2.4, -1.35, -2.55],
    mass: 5.0, speed: 3.5, body: 0xc9cdd3,
    trailer: {
      length: 8.66, height: 2.0, mass: 4.5,
      kingpin: 0.8,          // kingpin sits this far behind the trailer's front face
      hitchX: -1.95,         // fifth wheel position relative to tractor center
      axleXs: [-2.45, -3.55],// relative to trailer body center
      wheelR: 0.5,
    },
  },
};

const FRAME = { id: 'frame', density: 0, ea: 60000, maxTension: 1e9, maxCompression: 1e9, drivable: false, tensionOnly: false };

// One rigid cluster: 4 braced frame nodes + sprung wheels.
function buildBody(sim, { fx, rx, y, topH, mass, axles, spawnY, drive }) {
  const nNodes = 4 + axles.length;
  const nodeMass = mass / nNodes;
  const mk = (x, yy, m) => sim.addNode(x, yy, { vehicle: true, baseMass: m, r: 0.15 });
  const body = {
    fLow: mk(fx, y, nodeMass),
    rLow: mk(rx, y, nodeMass),
    fTop: mk(fx - (fx - rx) * 0.1, y + topH, nodeMass),
    rTop: mk(rx + (fx - rx) * 0.1, y + topH, nodeMass),
    wheels: [],
    drive,
  };
  const pairs = [
    [body.fLow, body.rLow], [body.fTop, body.rTop],
    [body.fLow, body.fTop], [body.rLow, body.rTop],
    [body.fLow, body.rTop], [body.rLow, body.fTop],
  ];
  for (const [a, b] of pairs) sim.addBeam(a, b, FRAME, { vehicle: true, unbreakable: true, noCollide: true });

  // suspension: ~5% strain under this body's static per-axle load
  const suspEA = (mass * 9.81 / axles.length) / 0.05;
  const susp = { ...FRAME, id: 'susp', ea: suspEA };
  const suspTop = { ...FRAME, id: 'susp', ea: suspEA * 0.6 };
  for (const ax of axles) {
    const wn = mk(ax.x, spawnY + ax.r, nodeMass);
    sim.addBeam(wn, body.fLow, susp, { vehicle: true, unbreakable: true, noCollide: true });
    sim.addBeam(wn, body.rLow, susp, { vehicle: true, unbreakable: true, noCollide: true });
    sim.addBeam(wn, ax.x > (fx + rx) / 2 ? body.fTop : body.rTop, suspTop, { vehicle: true, unbreakable: true, noCollide: true });
    body.wheels.push(sim.addWheel(wn, ax.r, { freeRoll: !drive }));
  }
  body.nodes = [body.fLow, body.rLow, body.fTop, body.rTop, ...body.wheels.map(w => w.node)];
  return body;
}

export class Vehicle {
  constructor(sim, type, spawnX, spawnY) {
    this.sim = sim;
    this.type = type;
    this.done = false;
    this.failed = false;
    this.failReason = null;
    this.driving = false;
    const t = type;
    const frameY = spawnY + t.wheelR + 0.55;

    this.tractor = buildBody(sim, {
      fx: spawnX + t.wheelBase / 2,
      rx: spawnX - t.wheelBase / 2,
      y: frameY,
      topH: t.height,
      mass: t.mass,
      axles: t.axleXs.map(ax => ({ x: spawnX + ax, r: t.wheelR })),
      spawnY,
      drive: true,
    });
    this.bodies = [this.tractor];

    if (t.trailer) {
      const tr = t.trailer;
      const hitchAbs = spawnX + tr.hitchX;
      const trailerCx = hitchAbs + tr.kingpin - tr.length / 2;
      this.trailerBody = buildBody(sim, {
        fx: hitchAbs,                       // front low node IS the kingpin
        rx: trailerCx - tr.length / 2 + 1.2,
        y: frameY + 0.42,                   // fifth-wheel deck height
        topH: tr.height,
        mass: tr.mass,
        axles: tr.axleXs.map(ax => ({ x: trailerCx + ax, r: tr.wheelR })),
        spawnY,
        drive: false,
      });
      // kingpin: pin the trailer's front node into the tractor frame.
      // Two distance constraints fix the point; rotation stays free.
      sim.addBeam(this.trailerBody.fLow, this.tractor.rLow, FRAME, { vehicle: true, unbreakable: true, noCollide: true });
      sim.addBeam(this.trailerBody.fLow, this.tractor.fLow, FRAME, { vehicle: true, unbreakable: true, noCollide: true });
      this.bodies.push(this.trailerBody);
    }

    this.wheels = this.bodies.flatMap(b => b.wheels);
    this.allNodes = this.bodies.flatMap(b => b.nodes);
    // drive authority: driven wheels must accelerate the whole rig, and the
    // controller acts only on the wheel nodes' share of the mass
    const totalMass = t.mass + (t.trailer?.mass ?? 0);
    const drivenWheelMass = this.tractor.wheels.length * (t.mass / this.tractor.nodes.length);
    for (const w of this.tractor.wheels) w.driveAccel = 8 * totalMass / drivenWheelMass;
    sim.recomputeMasses();
  }

  start() {
    this.driving = true;
    for (const w of this.tractor.wheels) w.targetSpeed = this.type.speed;
  }

  stop() {
    for (const w of this.wheels) { w.targetSpeed = 0; w.brake = true; }
  }

  get fLow() { return this.tractor.fLow; }
  get rLow() { return this.tractor.rLow; }
  get x() { return (this.tractor.fLow.x + this.tractor.rLow.x) / 2; }
  get y() { return (this.tractor.fLow.y + this.tractor.rLow.y) / 2; }
  get rearX() {
    const b = this.bodies[this.bodies.length - 1];
    return b.rLow.x;
  }
  get angle() { return Math.atan2(this.tractor.fLow.y - this.tractor.rLow.y, this.tractor.fLow.x - this.tractor.rLow.x); }
  get speed() {
    const n = this.tractor.rLow;
    return Math.hypot(n.x - n.px, n.y - n.py);
  }

  update(level) {
    if (this.failed) return;
    if (!this.done && this.rearX >= level.finishX) {
      this.done = true; // keep rolling off-stage
    }
    const failY = level.failY ?? (level.waterY ?? -20);
    for (const b of this.bodies) {
      const lowY = (b.fLow.y + b.rLow.y) / 2;
      if (lowY < failY + this.type.wheelR) {
        this.failed = true;
        this.failReason = level.waterY != null && lowY < level.waterY ? 'splashed into the water' : 'fell into the ravine';
        this.stop();
        return;
      }
      const topY = (b.fTop.y + b.rTop.y) / 2;
      if (!this.done && topY < lowY - 0.3) {
        this.failed = true;
        this.failReason = b === this.tractor ? 'flipped over' : 'jackknifed — the trailer flipped';
        this.stop();
        return;
      }
    }
  }
}
