// Bridge design model: the player's drawing, independent of any live sim.
// Pure JS so it runs headless in Node tests.

import { MATERIALS } from './materials.js';
import { Sim } from './physics.js';

export const GRID = 0.5;        // snap grid in meters
export const SNAP_NODE = 0.45;  // merge-with-existing-node radius
export const MIN_BEAM = 0.49;

let DID = 1;

export class Design {
  constructor(level) {
    this.level = level;
    this.nodes = []; // {id, x, y, anchor}
    this.beams = []; // {id, a, b, mat}  a/b are node ids
    for (const a of level.anchors) {
      this.nodes.push({ id: DID++, x: a.x, y: a.y, anchor: true });
    }
  }

  node(id) { return this.nodes.find(n => n.id === id); }

  snapPoint(x, y) {
    // prefer existing nodes
    let best = null, bestD = SNAP_NODE;
    for (const n of this.nodes) {
      const d = Math.hypot(n.x - x, n.y - y);
      if (d < bestD) { best = n; bestD = d; }
    }
    if (best) return { x: best.x, y: best.y, node: best };
    return {
      x: Math.round(x / GRID) * GRID,
      y: Math.round(y / GRID) * GRID,
      node: null,
    };
  }

  inBuildArea(x, y) {
    const a = this.level.buildArea;
    return x >= a.x0 && x <= a.x1 && y >= a.y0 && y <= a.y1;
  }

  validateBeam(p1, p2, matId, budget) {
    const mat = MATERIALS[matId];
    const len = Math.hypot(p2.x - p1.x, p2.y - p1.y);
    if (len < MIN_BEAM) return { ok: false, reason: 'Too short' };
    if (len > mat.maxLen) return { ok: false, reason: `${mat.name} max ${mat.maxLen}m` };
    if (!this.inBuildArea(p1.x, p1.y) || !this.inBuildArea(p2.x, p2.y))
      return { ok: false, reason: 'Outside build area' };
    const a = p1.node, b = p2.node;
    if (a && b && a === b) return { ok: false, reason: 'Too short' };
    if (a && b && this.beams.some(bm => !((bm.a !== a.id || bm.b !== b.id) && (bm.a !== b.id || bm.b !== a.id))))
      return { ok: false, reason: 'Duplicate member' };
    const cost = len * mat.costPerM;
    if (this.cost() + cost > budget + 1e-6) return { ok: false, reason: 'Over budget' };
    return { ok: true, cost, len };
  }

  addBeam(p1, p2, matId) {
    const a = p1.node ?? this.makeNode(p1.x, p1.y);
    const b = p2.node ?? this.makeNode(p2.x, p2.y);
    const beam = { id: DID++, a: a.id, b: b.id, mat: matId };
    this.beams.push(beam);
    return beam;
  }

  makeNode(x, y) {
    const n = { id: DID++, x, y, anchor: false };
    this.nodes.push(n);
    return n;
  }

  removeBeam(id) {
    const i = this.beams.findIndex(b => b.id === id);
    if (i < 0) return;
    this.beams.splice(i, 1);
    this.pruneOrphans();
  }

  pruneOrphans() {
    const used = new Set();
    for (const b of this.beams) { used.add(b.a); used.add(b.b); }
    this.nodes = this.nodes.filter(n => n.anchor || used.has(n.id));
  }

  clear() {
    this.beams = [];
    this.pruneOrphans();
  }

  cost() {
    let c = 0;
    for (const b of this.beams) {
      const a = this.node(b.a), d = this.node(b.b);
      c += Math.hypot(d.x - a.x, d.y - a.y) * MATERIALS[b.mat].costPerM;
    }
    return c;
  }

  beamLen(b) {
    const a = this.node(b.a), d = this.node(b.b);
    return Math.hypot(d.x - a.x, d.y - a.y);
  }

  serialize() {
    return JSON.stringify({
      nodes: this.nodes.map(n => [n.id, +n.x.toFixed(3), +n.y.toFixed(3), n.anchor ? 1 : 0]),
      beams: this.beams.map(b => [b.id, b.a, b.b, b.mat]),
    });
  }

  static deserialize(json, level) {
    const d = new Design(level);
    try {
      const data = JSON.parse(json);
      d.nodes = data.nodes.map(([id, x, y, a]) => ({ id, x, y, anchor: !!a }));
      d.beams = data.beams.map(([id, a, b, mat]) => ({ id, a, b, mat }));
      // re-pin anchors to current level definition (robust to level tweaks)
      for (const a of level.anchors) {
        const hit = d.nodes.find(n => Math.hypot(n.x - a.x, n.y - a.y) < 0.3);
        if (hit) { hit.anchor = true; hit.x = a.x; hit.y = a.y; }
        else d.nodes.push({ id: DID++, x: a.x, y: a.y, anchor: true });
      }
      const maxId = Math.max(0, ...d.nodes.map(n => n.id), ...d.beams.map(b => b.id));
      if (maxId >= DID) DID = maxId + 1;
    } catch (e) { /* fall through to fresh design */ }
    return d;
  }

  // Instantiate this design into a live physics sim.
  buildSim(opts = {}) {
    const level = this.level;
    const sim = new Sim({
      groundY: level.groundY,
      waterY: level.waterY ?? -1e9,
      ...opts,
    });
    const map = new Map();
    for (const n of this.nodes) {
      map.set(n.id, sim.addNode(n.x, n.y, { pinned: n.anchor }));
    }
    const beamMap = new Map();
    for (const b of this.beams) {
      const sb = sim.addBeam(map.get(b.a), map.get(b.b), MATERIALS[b.mat]);
      sb.designId = b.id;
      beamMap.set(b.id, sb);
    }
    sim.recomputeMasses();
    return { sim, nodeMap: map, beamMap };
  }
}

// Reference design generator: a Warren-style truss with road deck across the
// gap. Used by headless tests (and as a sanity benchmark for level tuning).
export function generateTrussDesign(level, { deckMat = 'road', trussMat = 'wood', panel = 3.5, height = 3 } = {}) {
  const d = new Design(level);
  const link = (a, b, mat) => d.beams.push({ id: DID++, a: a.id, b: b.id, mat });
  const anchorNode = (p) =>
    d.nodes.find(nn => nn.anchor && Math.hypot(nn.x - p.x, nn.y - p.y) < 0.5) || d.makeNode(p.x, p.y);
  // chain a truss between each consecutive pair of in-gap anchors
  const piers = level.anchors
    .filter(a => a.x >= level.gap.x0 - 0.5 && a.x <= level.gap.x1 + 0.5)
    .sort((a, b) => a.x - b.x);
  for (let s = 0; s < piers.length - 1; s++) {
    const left = piers[s], right = piers[s + 1];
    const span = right.x - left.x;
    if (span < 1.5) continue;
    const n = Math.max(2, Math.ceil(span / panel));
    const deckNodes = [];
    for (let i = 0; i <= n; i++) {
      const x = left.x + (span * i) / n;
      const y = left.y + ((right.y - left.y) * i) / n;
      deckNodes.push(i === 0 || i === n ? anchorNode({ x, y }) : d.makeNode(x, y));
    }
    const topNodes = [];
    for (let i = 0; i < n; i++) {
      const x = (deckNodes[i].x + deckNodes[i + 1].x) / 2;
      const y = (deckNodes[i].y + deckNodes[i + 1].y) / 2 + height;
      topNodes.push(d.makeNode(x, y));
    }
    for (let i = 0; i < n; i++) link(deckNodes[i], deckNodes[i + 1], deckMat);
    for (let i = 0; i < n; i++) {
      link(deckNodes[i], topNodes[i], trussMat);
      link(topNodes[i], deckNodes[i + 1], trussMat);
      if (i > 0) link(topNodes[i - 1], topNodes[i], trussMat);
    }
  }
  return d;
}
