// src/settle/climb.js -- OWNER D3. The shared climb graph (SPEC-systems "D3"): climbables register nodes and
// edges; queries go through a spatial hash; path() is A* with an admissible Euclidean heuristic.
// Semantics kept from the `spec` stub: add() replaces a climbable with the same id, every edge is stored in both
// directions (the reverse copy has a/b swapped and the same mode and cost), node.climbableId is the owner's id.
const CELL = 4;

class Heap {
  constructor() { this.a = []; }
  get size() { return this.a.length; }
  push(k, v) {
    const a = this.a; a.push([k, v]);
    let i = a.length - 1;
    while (i > 0) { const p = (i - 1) >> 1; if (a[p][0] <= a[i][0]) break; [a[p], a[i]] = [a[i], a[p]]; i = p; }
  }
  pop() {
    const a = this.a, top = a[0], last = a.pop();
    if (a.length) {
      a[0] = last; let i = 0;
      for (;;) {
        const l = 2 * i + 1, r = l + 1; let m = i;
        if (l < a.length && a[l][0] < a[m][0]) m = l;
        if (r < a.length && a[r][0] < a[m][0]) m = r;
        if (m === i) break; [a[m], a[i]] = [a[i], a[m]]; i = m;
      }
    }
    return top[1];
  }
}

export function createClimbGraph(ctx) {
  const nodes = new Map(), adj = new Map(), owners = new Map(), cells = new Map();
  let hScale = 1;                       // min cost/distance over all edges seen: keeps the heuristic admissible
  const ck = (x, z) => Math.floor(x / CELL) + ',' + Math.floor(z / CELL);
  const link = (a, b, e) => { (adj.get(a) || adj.set(a, []).get(a)).push({ to: b, mode: e.mode, cost: e.cost }); };
  const dist = (p, q) => Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z);

  function unlinkNode(id) {
    for (const e of adj.get(id) || []) {
      const back = adj.get(e.to);
      if (back) adj.set(e.to, back.filter(x => x.to !== id));
    }
    adj.delete(id);
    const n = nodes.get(id);
    if (n) { const c = cells.get(n._cell); c?.delete(id); if (c && !c.size) cells.delete(n._cell); }
    nodes.delete(id);
  }

  const api = {
    /** Register a climbable {id, kind, nodes:[Node], edges:[Edge]}. Replaces any climbable with the same id. */
    add(cl) {
      api.remove(cl.id);
      owners.set(cl.id, cl);
      for (const n of cl.nodes) {
        const node = { ...n, pos: { x: n.pos.x, y: n.pos.y, z: n.pos.z }, climbableId: cl.id };
        Object.defineProperty(node, '_cell', { value: ck(node.pos.x, node.pos.z), enumerable: false });
        nodes.set(n.id, node);
        (cells.get(node._cell) || cells.set(node._cell, new Set()).get(node._cell)).add(n.id);
      }
      for (const e of cl.edges) {
        const pa = nodes.get(e.a)?.pos, pb = nodes.get(e.b)?.pos;
        if (pa && pb) { const d = dist(pa, pb); if (d > 1e-6) hScale = Math.min(hScale, e.cost / d); }
        link(e.a, e.b, e); link(e.b, e.a, e);
      }
      if (hScale < 0) hScale = 0;
    },
    remove(id) {
      const cl = owners.get(id); if (!cl) return;
      for (const n of cl.nodes) unlinkNode(n.id);
      owners.delete(id);
    },
    node: id => nodes.get(id) ?? null,
    climbable: id => owners.get(id) ?? null,
    neighbors: id => (adj.get(id) ?? []).filter(e => nodes.has(e.to)),
    /** Nodes within r (3D) of pos, nearest first, optionally filtered. */
    nodesNear(pos, r, filter) {
      const out = [], y = pos.y ?? 0;
      const x0 = Math.floor((pos.x - r) / CELL), x1 = Math.floor((pos.x + r) / CELL);
      const z0 = Math.floor((pos.z - r) / CELL), z1 = Math.floor((pos.z + r) / CELL);
      for (let i = x0; i <= x1; i++) for (let j = z0; j <= z1; j++) {
        const c = cells.get(i + ',' + j); if (!c) continue;
        for (const id of c) {
          const n = nodes.get(id), d = Math.hypot(n.pos.x - pos.x, n.pos.y - y, n.pos.z - pos.z);
          if (d <= r && (!filter || filter(n))) out.push([d, n]);
        }
      }
      return out.sort((a, b) => a[0] - b[0]).map(x => x[1]);
    },
    /** Least-cost node path (A*), or null when unreachable. */
    path(from, to) {
      if (!nodes.has(from) || !nodes.has(to)) return null;
      if (from === to) return [from];
      const goal = nodes.get(to).pos, h = id => hScale * dist(nodes.get(id).pos, goal);
      const g = new Map([[from, 0]]), prev = new Map([[from, null]]), closed = new Set(), open = new Heap();
      open.push(h(from), from);
      api.lastExpanded = 0;
      while (open.size) {
        const c = open.pop();
        if (closed.has(c)) continue;
        if (c === to) break;
        closed.add(c); api.lastExpanded++;
        const gc = g.get(c);
        for (const e of adj.get(c) || []) {
          if (!nodes.has(e.to) || closed.has(e.to)) continue;
          const ng = gc + e.cost;
          if (ng < (g.get(e.to) ?? Infinity)) { g.set(e.to, ng); prev.set(e.to, c); open.push(ng + h(e.to), e.to); }
        }
      }
      if (!prev.has(to)) return null;
      const p = []; for (let c = to; c !== null; c = prev.get(c)) p.unshift(c);
      return p;
    },
    /** Total cost of a node path (sum of the cheapest edge between consecutive nodes). */
    pathCost(p) {
      let s = 0;
      for (let i = 1; i < (p?.length ?? 0); i++) s += Math.min(...api.neighbors(p[i - 1]).filter(e => e.to === p[i]).map(e => e.cost));
      return s;
    },
    lastExpanded: 0,
    get count() { return nodes.size; },
    get climbableCount() { return owners.size; },
  };
  return api;
}
