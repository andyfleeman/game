// Vehicle simulation: rigid-ish Verlet clusters with driven wheels.
// Pure JS (renderer builds meshes separately and follows these bodies).

export const VEHICLE_TYPES = {
  car: {
    id: 'car', name: 'Car',
    length: 3.8, height: 1.1, wheelR: 0.36, wheelBase: 2.5,
    mass: 1.3, speed: 5.0,
    body: 0x2b6cb8,
  },
  pickup: {
    id: 'pickup', name: 'Pickup Truck',
    length: 4.6, height: 1.4, wheelR: 0.44, wheelBase: 3.0,
    mass: 2.4, speed: 4.2,
    body: 0xc2452f,
  },
  semi: {
    id: 'semi', name: 'Heavy Semi',
    length: 8.2, height: 2.2, wheelR: 0.55, wheelBase: 5.6,
    mass: 9.0, speed: 3.2,
    body: 0x2f7d4f,
    triAxle: true,
  },
};

export class Vehicle {
  constructor(sim, type, spawnX, spawnY, opts = {}) {
    this.sim = sim;
    this.type = type;
    this.done = false;     // crossed the finish line
    this.failed = false;   // fell / drowned / flipped
    this.failReason = null;
    this.driving = false;
    const t = type;
    const y = spawnY + t.wheelR + 0.55;
    const hx = t.wheelBase / 2;
    const nodeMass = t.mass / (t.triAxle ? 7 : 6);

    const mk = (x, yy, m) => sim.addNode(x, yy, { vehicle: true, baseMass: m, r: 0.15 });
    // chassis: low front/rear + top front/rear, fully braced
    this.fLow = mk(spawnX + hx, y, nodeMass);
    this.rLow = mk(spawnX - hx, y, nodeMass);
    this.fTop = mk(spawnX + hx * 0.8, y + t.height, nodeMass);
    this.rTop = mk(spawnX - hx * 0.8, y + t.height, nodeMass);
    this.chassisNodes = [this.fLow, this.rLow, this.fTop, this.rTop];
    const frame = { id: 'frame', density: 0, ea: 60000, maxTension: 1e9, maxCompression: 1e9, drivable: false, tensionOnly: false };
    const pairs = [
      [this.fLow, this.rLow], [this.fTop, this.rTop],
      [this.fLow, this.fTop], [this.rLow, this.rTop],
      [this.fLow, this.rTop], [this.rLow, this.fTop],
    ];
    this.frameBeams = pairs.map(([a, b]) =>
      sim.addBeam(a, b, frame, { vehicle: true, unbreakable: true, noCollide: true }));

    // wheels with simple 2-constraint suspension
    const wheelMass = t.mass / (t.triAxle ? 7 : 6);
    // suspension stiffness: ~5% strain under this vehicle's static wheel load
    const suspEA = (t.mass * 9.81 / (t.triAxle ? 3 : 2)) / 0.05;
    const susp = { id: 'susp', density: 0, ea: suspEA, maxTension: 1e9, maxCompression: 1e9, drivable: false, tensionOnly: false };
    const axleXs = t.triAxle ? [hx, -hx * 0.45, -hx] : [hx, -hx];
    // drive accel is applied at wheel nodes only; scale by mass ratio so the
    // whole body sees ~8 m/s^2 of authority regardless of vehicle layout
    const driveAccel = 8 * t.mass / (wheelMass * axleXs.length);
    this.wheels = axleXs.map(ax => {
      const wn = mk(spawnX + ax, spawnY + t.wheelR, wheelMass);
      sim.addBeam(wn, this.fLow, susp, { vehicle: true, unbreakable: true, noCollide: true });
      sim.addBeam(wn, this.rLow, susp, { vehicle: true, unbreakable: true, noCollide: true });
      sim.addBeam(wn, ax > 0 ? this.fTop : this.rTop, susp, { vehicle: true, unbreakable: true, noCollide: true, ea: suspEA * 0.6 });
      return sim.addWheel(wn, t.wheelR, { driveAccel });
    });
    sim.recomputeMasses();
  }

  start() {
    this.driving = true;
    for (const w of this.wheels) w.targetSpeed = this.type.speed;
  }

  stop() {
    for (const w of this.wheels) { w.targetSpeed = 0; w.brake = true; }
  }

  get x() { return (this.fLow.x + this.rLow.x) / 2; }
  get y() { return (this.fLow.y + this.rLow.y) / 2; }
  get angle() { return Math.atan2(this.fLow.y - this.rLow.y, this.fLow.x - this.rLow.x); }
  get speed() {
    const n = this.rLow;
    return Math.hypot(n.x - n.px, n.y - n.py);
  }

  update(level) {
    if (this.failed) return;
    if (!this.done && this.x >= level.finishX) {
      this.done = true; // keep rolling off-stage
    }
    const failY = level.failY ?? (level.waterY ?? -20);
    if (this.y < failY + this.type.wheelR) {
      this.failed = true;
      this.failReason = level.waterY != null && this.y < level.waterY ? 'splashed into the water' : 'fell into the ravine';
      this.stop();
      return;
    }
    // flipped: top of chassis below bottom
    const topY = (this.fTop.y + this.rTop.y) / 2;
    if (!this.done && topY < this.y - 0.3) {
      this.failed = true;
      this.failReason = 'flipped over';
      this.stop();
    }
  }
}
