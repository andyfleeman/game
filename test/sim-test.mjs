// Headless physics validation. Run: node test/sim-test.mjs
// Verifies the structural tuning: a sensible truss carries the truck,
// an unsupported flat span collapses, and the solver stays numerically sane.

import { LEVELS, makeSandboxLevel } from '../src/levels.js';
import { Design, generateTrussDesign } from '../src/bridge.js';
import { Vehicle, VEHICLE_TYPES } from '../src/vehicles.js';

const DT = 1 / 60;
let failures = 0;

function check(name, cond, detail = '') {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`);
  if (!cond) failures++;
}

function runScenario(level, design, vehicleTypeId, seconds = 40) {
  const { sim } = design.buildSim();
  // settle the bare bridge
  for (let t = 0; t < 1.2; t += DT) sim.step(DT);
  const spawnY = level.groundY(level.spawnX);
  const veh = new Vehicle(sim, VEHICLE_TYPES[vehicleTypeId], level.spawnX, spawnY);
  for (let t = 0; t < 0.6; t += DT) sim.step(DT);
  veh.start();
  let maxStress = 0;
  for (let t = 0; t < seconds; t += DT) {
    sim.step(DT);
    veh.update(level);
    maxStress = Math.max(maxStress, sim.maxStressSeen);
    if (veh.done || veh.failed) break;
  }
  const nan = sim.nodes.some(n => !Number.isFinite(n.x) || !Number.isFinite(n.y));
  return { sim, veh, maxStress, nan };
}

// ---- Test 1: generated truss on level 1 carries the pickup ----
{
  const level = LEVELS[0];
  const design = generateTrussDesign(level, { trussMat: 'wood', panel: 3.5, height: 3 });
  const cost = design.cost();
  const r = runScenario(level, design, 'pickup');
  check('L1 truss: pickup crosses', r.veh.done && !r.veh.failed,
    `done=${r.veh.done} failed=${r.veh.failed} (${r.veh.failReason ?? ''}) broken=${r.sim.brokenCount} maxStress=${r.maxStress.toFixed(2)}`);
  check('L1 truss: no members broke', r.sim.brokenCount === 0, `broken=${r.sim.brokenCount}`);
  check('L1 truss: within budget', cost <= level.budget, `cost=${cost.toFixed(0)} budget=${level.budget}`);
  check('L1 truss: numerically finite', !r.nan);
}

// ---- Test 2: unsupported flat deck collapses under the pickup ----
{
  const level = LEVELS[0];
  const design = new Design(level);
  const left = design.nodes.find(n => n.anchor && n.x === 0);
  const right = design.nodes.find(n => n.anchor && n.x === 14);
  const m1 = design.makeNode(4.5, 0);
  const m2 = design.makeNode(9.5, 0);
  design.beams.push({ id: 9001, a: left.id, b: m1.id, mat: 'road' });
  design.beams.push({ id: 9002, a: m1.id, b: m2.id, mat: 'road' });
  design.beams.push({ id: 9003, a: m2.id, b: right.id, mat: 'road' });
  const r = runScenario(level, design, 'pickup', 30);
  check('L1 flat deck: design fails', r.veh.failed || r.sim.brokenCount > 0,
    `failed=${r.veh.failed} (${r.veh.failReason ?? ''}) broken=${r.sim.brokenCount} maxStress=${r.maxStress.toFixed(2)}`);
}

// ---- Test 3: bare truss settles without drift or breakage ----
{
  const level = LEVELS[0];
  const design = generateTrussDesign(level, { trussMat: 'wood' });
  const { sim } = design.buildSim();
  for (let t = 0; t < 6; t += DT) sim.step(DT);
  let maxV = 0;
  for (const n of sim.nodes) maxV = Math.max(maxV, Math.hypot(n.x - n.px, n.y - n.py) / DT * sim.opts.substeps);
  const nan = sim.nodes.some(n => !Number.isFinite(n.x));
  check('L1 truss settles (no breakage)', sim.brokenCount === 0, `broken=${sim.brokenCount}`);
  check('L1 truss settles (calm)', maxV < 0.5, `maxV=${maxV.toFixed(3)} m/s`);
  check('L1 truss settles (finite)', !nan);
  // sag check: deck midpoint shouldn't sag more than ~25cm
  let minY = 0;
  for (const n of sim.nodes) if (!n.debris && n.y < minY && Math.abs(n.x - 7) < 3) minY = Math.min(minY, n.y);
  check('L1 truss sag < 0.35m', minY > -0.35, `midSag=${minY.toFixed(3)}`);
}

// ---- Test 4: gorge level with semi over generated double-span ----
{
  const level = LEVELS[3];
  const design = generateTrussDesign(level, { trussMat: 'steel', panel: 3.3, height: 5 });
  const r = runScenario(level, design, 'semi', 60);
  check('L4 steel truss: semi crosses', r.veh.done && !r.veh.failed,
    `done=${r.veh.done} failed=${r.veh.failed} (${r.veh.failReason ?? ''}) broken=${r.sim.brokenCount} maxStress=${r.maxStress.toFixed(2)}`);
}

// ---- Test 5: chasm level is winnable with a suspension bridge in budget ----
{
  const level = LEVELS[5];
  const d = new Design(level);
  const L = d.nodes.find(n => n.anchor && n.x === 0);
  const R = d.nodes.find(n => n.anchor && n.x === 34);
  const hiL = d.nodes.find(n => n.anchor && n.x < -1);
  const hiR = d.nodes.find(n => n.anchor && n.x > 35);
  let id = 50000;
  const link = (a, b, mat) => d.beams.push({ id: id++, a: a.id, b: b.id, mat });
  // towers: single steel members (a segmented column would hinge and buckle)
  const tL2 = d.makeNode(0, 9);
  const tR2 = d.makeNode(34, 9);
  link(L, tL2, 'steel');
  link(R, tR2, 'steel');
  // back stays to the high cliff anchors
  link(tL2, hiL, 'cable'); link(tR2, hiR, 'cable');
  // deck: 10 road panels with hanger nodes
  const n = 10, span = 34;
  const deck = [L];
  for (let i = 1; i < n; i++) deck.push(d.makeNode((span * i) / n, 0));
  deck.push(R);
  for (let i = 0; i < n; i++) link(deck[i], deck[i + 1], 'road');
  // main cable: parabola through tower tops, low point ~1.4 above mid deck
  const cab = [tL2];
  for (let i = 1; i < n; i++) {
    const x = (span * i) / n;
    const t = x / span;
    const y = 9 - (9 - 1.4) * 4 * t * (1 - t);
    cab.push(d.makeNode(x, Math.round(y * 2) / 2));
  }
  cab.push(tR2);
  for (let i = 0; i < cab.length - 1; i++) link(cab[i], cab[i + 1], 'cable');
  // hangers
  for (let i = 1; i < n; i++) link(cab[i], deck[i], 'cable');
  const cost = d.cost();
  check('L6 suspension: within budget', cost <= level.budget, `cost=${cost.toFixed(0)} budget=${level.budget}`);
  const r1 = runScenario(level, d, 'pickup', 60);
  check('L6 suspension: pickup crosses', r1.veh.done && !r1.veh.failed,
    `done=${r1.veh.done} failed=${r1.veh.failed} (${r1.veh.failReason ?? ''}) broken=${r1.sim.brokenCount} maxStress=${r1.maxStress.toFixed(2)}`);
  const r2 = runScenario(level, d, 'semi', 80);
  check('L6 suspension: semi crosses', r2.veh.done && !r2.veh.failed,
    `done=${r2.veh.done} failed=${r2.veh.failed} (${r2.veh.failReason ?? ''}) broken=${r2.sim.brokenCount} maxStress=${r2.maxStress.toFixed(2)}`);
}

// ---- Test 6: sandbox level generates valid terrain and is crossable ----
{
  const level = makeSandboxLevel({ gap: 24, lift: 2, spire: true, vehicles: { car: 1, pickup: 1, semi: 1 } });
  check('Sandbox: anchors include spire', level.anchors.length === 3);
  check('Sandbox: profile monotone x', level.profile.every((p, i, a) => i === 0 || p[0] > a[i - 1][0]),
    JSON.stringify(level.profile));
  const design = generateTrussDesign(level, { trussMat: 'steel', panel: 3.2, height: 4 });
  const r = runScenario(level, design, 'semi', 70);
  check('Sandbox: semi crosses generated truss', r.veh.done && !r.veh.failed,
    `done=${r.veh.done} failed=${r.veh.failed} (${r.veh.failReason ?? ''}) broken=${r.sim.brokenCount} maxStress=${r.maxStress.toFixed(2)}`);
}

console.log(failures === 0 ? '\nAll checks passed.' : `\n${failures} check(s) FAILED.`);
process.exit(failures === 0 ? 0 : 1);
