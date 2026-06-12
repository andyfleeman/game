// Level definitions: terrain profile (side view), anchor points, budget,
// vehicle roster. Pure JS, shared by game and headless tests.

import { VEHICLE_TYPES } from './vehicles.js';

function makeGroundFn(profile) {
  return (x) => {
    if (x <= profile[0][0]) return profile[0][1];
    for (let i = 1; i < profile.length; i++) {
      if (x <= profile[i][0]) {
        const [x0, y0] = profile[i - 1];
        const [x1, y1] = profile[i];
        const t = (x - x0) / (x1 - x0);
        return y0 + (y1 - y0) * t;
      }
    }
    return profile[profile.length - 1][1];
  };
}

// Raise small abutment ramps at the gap lips so wheels roll flush onto the
// deck surface (deck top sits ~0.16m above its centerline at the anchors).
function addAbutments(profile, gap) {
  const out = [];
  const h = 0.165, ramp = 2.0; // flush with deck top surface (thick 0.16)
  for (const [x, y] of profile) {
    if (x === gap.x0) out.push([x - ramp, y], [x - 0.35, y + h], [x + 0.02, y + h]);
    else if (x === gap.x1) out.push([x - 0.02, y + h], [x + 0.35, y + h], [x + ramp, y]);
    else out.push([x, y]);
  }
  return out;
}

function level(def) {
  def.profile = addAbutments(def.profile, def.gap);
  def.groundY = makeGroundFn(def.profile);
  def.spawnX = def.spawnX ?? def.gap.x0 - 16;
  def.finishX = def.finishX ?? def.gap.x1 + 8;
  def.despawnX = def.finishX + 14;
  def.timeLimit = def.timeLimit ?? 90;
  def.failY = def.failY ?? ((def.waterY ?? -100) - 0.2);
  return def;
}

export const LEVELS = [
  level({
    name: 'First Crossing',
    subtitle: 'A 14 m creek gap. Get one pickup across.',
    hint: 'Draw a road deck across, then brace it with wood triangles above or below. Triangles are your friend.',
    budget: 4200,
    gap: { x0: 0, x1: 14 },
    profile: [[-60, 0], [0, 0], [2.6, -7.5], [5, -9], [9, -9], [11.4, -7.5], [14, 0], [80, 0]],
    waterY: -6.2,
    anchors: [{ x: 0, y: 0 }, { x: 14, y: 0 }],
    buildArea: { x0: -5, x1: 19, y0: -7, y1: 12 },
    vehicles: [{ type: 'pickup', delay: 0 }],
  }),
  level({
    name: 'The Widening',
    subtitle: 'The gap grows to 22 m. Same job, longer reach.',
    hint: 'A taller truss carries further. Mix in steel where wood members run long or hot.',
    budget: 7600,
    gap: { x0: 0, x1: 22 },
    profile: [[-60, 0], [0, 0], [3, -9], [7, -11], [15, -11], [19, -9], [22, 0], [90, 0]],
    waterY: -7.8,
    anchors: [{ x: 0, y: 0 }, { x: 22, y: 0 }],
    buildArea: { x0: -6, x1: 28, y0: -9, y1: 13 },
    vehicles: [{ type: 'pickup', delay: 0 }],
  }),
  level({
    name: 'Uphill Battle',
    subtitle: 'An 18 m gap, but the far bank sits 3.5 m higher.',
    hint: 'A sloped deck loads unevenly — the low side carries more. Anchor your bracing into the tall cliff.',
    budget: 7200,
    gap: { x0: 0, x1: 18 },
    profile: [[-60, 0], [0, 0], [3, -8.5], [7, -10], [12, -10], [15.5, -7], [18, 3.5], [90, 3.5]],
    waterY: -7.0,
    anchors: [{ x: 0, y: 0 }, { x: 18, y: 3.5 }, { x: 20.5, y: 6.5 }],
    buildArea: { x0: -6, x1: 25, y0: -8, y1: 15 },
    vehicles: [{ type: 'pickup', delay: 0 }, { type: 'car', delay: 4 }],
  }),
  level({
    name: 'The Gorge',
    subtitle: 'A 30 m gorge with one rock spire — and a 9-tonne semi.',
    hint: 'That central spire is an anchor. Two short bridges beat one long one. Concrete piers love compression.',
    budget: 12000,
    gap: { x0: 0, x1: 30 },
    profile: [[-60, 0], [0, 0], [3.5, -12], [8, -15], [13, -14], [14.2, -4], [15.8, -4], [17, -14], [22, -15], [26.5, -12], [30, 0], [100, 0]],
    waterY: -11.5,
    anchors: [{ x: 0, y: 0 }, { x: 30, y: 0 }, { x: 15, y: -4 }],
    buildArea: { x0: -6, x1: 36, y0: -13, y1: 14 },
    vehicles: [{ type: 'semi', delay: 0 }],
  }),
  level({
    name: 'Convoy',
    subtitle: '24 m across, three vehicles, one bridge. No refunds.',
    hint: 'Three vehicles can load the span at once. Design for the worst moment, not the first one.',
    budget: 10000,
    gap: { x0: 0, x1: 24 },
    profile: [[-60, 0], [0, 0], [3, -10], [8, -12], [16, -12], [21, -10], [24, 0], [95, 0]],
    waterY: -8.6,
    anchors: [{ x: 0, y: 0 }, { x: 24, y: 0 }],
    buildArea: { x0: -6, x1: 30, y0: -10, y1: 13 },
    vehicles: [
      { type: 'car', delay: 0 },
      { type: 'pickup', delay: 3.5 },
      { type: 'semi', delay: 7.5 },
    ],
    timeLimit: 110,
  }),
  level({
    name: 'The Chasm',
    subtitle: '34 m of nothing. No spire, no shortcuts, heavy load.',
    hint: 'Pure spans this long want suspension: build towers, hang cables, let the deck swing under them.',
    budget: 15500,
    gap: { x0: 0, x1: 34 },
    profile: [[-60, 5], [-12, 5], [-4, 0.4], [0, 0], [3.5, -16], [10, -19], [24, -19], [30.5, -16], [34, 0], [39, 0.4], [47, 5], [110, 5]],
    waterY: -15.0,
    anchors: [{ x: 0, y: 0 }, { x: 34, y: 0 }, { x: -4.5, y: 4.5 }, { x: 38.5, y: 4.5 }],
    buildArea: { x0: -9, x1: 43, y0: -14, y1: 18 },
    vehicles: [{ type: 'pickup', delay: 0 }, { type: 'semi', delay: 5 }],
    timeLimit: 120,
  }),
];

export function levelVehicles(def) {
  return def.vehicles.map(v => ({ ...v, type: VEHICLE_TYPES[v.type] }));
}

// ---------- sandbox ----------
export const DEFAULT_SANDBOX = {
  gap: 20,        // m, 8..40
  lift: 0,        // right-bank elevation, -4..8
  spire: false,   // central rock spire anchor
  towers: false,  // raised back terrain with high anchors (suspension play)
  vehicles: { car: 1, pickup: 1, semi: 0 },
};

const clampN = (v, a, b) => Math.max(a, Math.min(b, +v || 0));

export function makeSandboxLevel(cfg = {}) {
  const gap = clampN(cfg.gap ?? DEFAULT_SANDBOX.gap, 8, 40);
  const lift = clampN(cfg.lift ?? 0, -4, 8);
  const spire = !!cfg.spire && gap >= 16;
  const towers = !!cfg.towers;
  const depth = Math.max(8, gap * 0.52);
  const spireY = Math.min(0, lift) - 4;

  const profile = [];
  if (towers) profile.push([-60, 5], [-12, 5], [-4, 0.4]);
  else profile.push([-60, 0]);
  profile.push([0, 0]);
  const d1 = -depth * 0.82, d2 = -depth;
  if (spire) {
    profile.push([gap * 0.14, d1], [gap * 0.32, d2],
      [gap / 2 - 0.8, d2 * 0.93], [gap / 2 - 0.6, spireY], [gap / 2 + 0.6, spireY], [gap / 2 + 0.8, d2 * 0.93],
      [gap * 0.68, d2], [gap * 0.86, d1 + lift * 0.4]);
  } else {
    profile.push([gap * 0.16, d1], [gap * 0.35, d2], [gap * 0.65, d2], [gap * 0.84, d1 + lift * 0.4]);
  }
  profile.push([gap, lift]);
  if (towers) profile.push([gap + 5, lift + 0.4], [gap + 13, lift + 5], [110, lift + 5]);
  else profile.push([95, lift]);

  const anchors = [{ x: 0, y: 0 }, { x: gap, y: lift }];
  if (spire) anchors.push({ x: gap / 2, y: spireY });
  if (towers) anchors.push({ x: -4.5, y: 4.5 }, { x: gap + 4.5, y: lift + 4.5 });

  const counts = { ...DEFAULT_SANDBOX.vehicles, ...(cfg.vehicles ?? {}) };
  const vehicles = [];
  let delay = 0;
  for (const id of ['car', 'pickup', 'semi']) {
    for (let i = 0; i < clampN(counts[id], 0, 4); i++) {
      vehicles.push({ type: id, delay });
      delay += id === 'semi' ? 7 : 4;
    }
  }
  if (!vehicles.length) vehicles.push({ type: 'pickup', delay: 0 });

  return level({
    name: 'Sandbox',
    subtitle: `${gap} m gap · free build`,
    hint: 'No budget, your rules. Open “Terrain & Traffic” in the tools panel to reshape the site.',
    sandbox: true,
    budget: Infinity,
    gap: { x0: 0, x1: gap },
    profile,
    waterY: -depth + 2.6,
    anchors,
    buildArea: {
      x0: towers ? -9 : -6, x1: gap + (towers ? 9 : 6),
      y0: -depth + 1, y1: Math.max(13, gap * 0.45) + Math.max(0, lift),
    },
    vehicles,
    timeLimit: 70 + gap * 2.5 + vehicles.length * 12,
  });
}
