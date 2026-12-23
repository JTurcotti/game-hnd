// src/settle/kit.js -- OWNER D3. Small shared helpers for the hamlet builders: seeded colours and the
// climbable builder (nodes + edges with ids `<climbableId>#<n>`).
import * as THREE from 'three';
import { Rng } from '../core/rng.js';

/** A colour from a hex with seeded lightness/hue jitter (returned in THREE's linear working space). */
export function tint(rng, hex, light = 0.08, warm = 0.02) {
  const c = new THREE.Color(hex), k = 1 + rng.range(-light, light), w = rng.range(-warm, warm);
  c.r = Math.max(0, c.r * k * (1 + w)); c.g = Math.max(0, c.g * k); c.b = Math.max(0, c.b * k * (1 - w));
  return c;
}
export const col = hex => new THREE.Color(hex);

export class ClimbBuilder {
  constructor(id, kind) { this.id = id; this.kind = kind; this.nodes = []; this.edges = []; this.pos = new Map(); }
  node(p, kind, surface) {
    const id = `${this.id}#${this.nodes.length}`;
    const pos = { x: p.x, y: p.y, z: p.z };
    this.nodes.push({ id, pos, kind, surface }); this.pos.set(id, pos);
    return id;
  }
  /** Edge with a cost of at least the distance (so A* stays admissible): walk 1x, climb 1.6x, jump 1.4x + 0.5. */
  edge(a, b, mode, cost) {
    const p = this.pos.get(a), q = this.pos.get(b);
    const d = p && q ? Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z) : 1;
    cost ??= mode === 'walk' ? d * 1.05 : mode === 'climb' ? d * 1.6 + 0.6 : mode === 'jump' ? d * 1.4 + 0.5 : d * 1.2;
    this.edges.push({ a, b, mode, cost: Math.max(cost, d) });
  }
  /** Walk edges along a chain of node ids. */
  chain(ids, mode = 'walk') { for (let k = 1; k < ids.length; k++) this.edge(ids[k - 1], ids[k], mode); }
  toClimbable() { return { id: this.id, kind: this.kind, nodes: this.nodes, edges: this.edges }; }
}

export const rngOf = seed => new Rng(seed >>> 0);
