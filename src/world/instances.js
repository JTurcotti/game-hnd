// src/world/instances.js -- OWNER D2. Global InstancedMesh pools: one mesh per species per LOD part (bark, leaves),
// plus bushes, rocks (round, angular), logs, stumps and reeds. rebuild() refills them from the loaded chunks,
// choosing near/far tree LOD by distance to the focus. Draw calls stay constant however many chunks are loaded.
import * as THREE from 'three';

export const TREE_NEAR = 62;            // metres: full trees inside, impostor-like far trees outside
const SMALL_FAR = 140;                  // bushes, reeds and small rocks are drawn within this distance
const BUSH_FAR = 100;                   // bushes are the densest small pool; a shorter range keeps triangles in budget

export function makePools(ctx, models, mats) {
  const group = new THREE.Group(); group.name = 'world-vegetation';
  const pools = {};
  const mk = (name, geo, mat, { cast = true, color = false, cap = 256 } = {}) => {
    const p = { name, geo, mat, cast, color, cap: 0, mesh: null };
    p.ensure = n => {
      if (p.mesh && n <= p.cap) return;
      const size = Math.max(cap, 1 << Math.ceil(Math.log2(Math.max(n, 1) * 1.25)));
      if (p.mesh) { group.remove(p.mesh); p.mesh.dispose(); }
      const m = new THREE.InstancedMesh(geo, mat, size);
      m.name = 'w:' + name; m.frustumCulled = false; m.castShadow = cast; m.count = 0;
      // Foliage cards self-shadow into near-black blobs with a shadow map; they only cast.
      m.receiveShadow = !/leaves|^bush/.test(name);
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      if (mat.customDepth) m.customDepthMaterial = mat.customDepth;
      if (color) m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(size * 3).fill(1), 3);
      group.add(m); p.mesh = m; p.cap = size;
    };
    p.ensure(cap);
    pools[name] = p;
  };
  for (const sp of ['oak', 'birch', 'pine']) {
    const t = models.trees[sp];
    mk(sp + ':bark:near', t.near.bark, mats.bark[sp], { cap: 512 });
    mk(sp + ':leaves:near', t.near.leaves, mats.leaves[sp], { color: true, cap: 512 });
    mk(sp + ':bark:far', t.far.bark, mats.bark[sp], { cast: false, cap: 2048 });
    mk(sp + ':leaves:far', t.far.leaves, mats.leaves[sp], { cast: false, color: true, cap: 2048 });
  }
  mk('bush', models.bush, mats.bush, { color: true, cap: 1024 });
  mk('rock:round', models.rockRound, mats.rock, { cap: 512 });
  mk('rock:angular', models.rockAngular, mats.rock, { cap: 1024 });
  mk('rock:crag', models.rockCrag, mats.rock, { cap: 512 });
  mk('log', models.log, mats.log, { cap: 256 });
  mk('stump', models.stump, mats.log, { cap: 256 });
  mk('reeds', models.reeds, mats.reeds, { cast: false, cap: 1024 });

  const col = new THREE.Color();
  /** Refill every pool. `chunks` is an iterable of chunk records with `.content`. */
  function rebuild(chunks, focus) {
    const buckets = {}; for (const k in pools) buckets[k] = [];
    const fx = focus.x, fz = focus.z;
    const near = (o, r) => (o.x - fx) ** 2 + (o.z - fz) ** 2 < r * r;
    for (const ch of chunks) {
      const c = ch.content; if (!c) continue;
      for (const t of c.trees) {
        const lod = near(t, TREE_NEAR) ? 'near' : 'far';
        buckets[`${t.species}:bark:${lod}`].push(t); buckets[`${t.species}:leaves:${lod}`].push(t);
      }
      for (const b of c.bushes) if (near(b, BUSH_FAR)) buckets.bush.push(b);
      for (const r of c.rocks.round) buckets['rock:round'].push(r);
      for (const r of c.rocks.angular) if (near(r, SMALL_FAR) || r.m[5] > 0.9) buckets['rock:angular'].push(r);
      for (const r of c.rocks.crag ?? []) buckets['rock:crag'].push(r);
      for (const l of c.logs) buckets.log.push(l);
      for (const s of c.stumps) buckets.stump.push(s);
      for (const r of c.reeds) if (near(r, SMALL_FAR)) buckets.reeds.push(r);
    }
    let instances = 0;
    for (const k in pools) {
      const p = pools[k], list = buckets[k];
      p.ensure(list.length);
      const arr = p.mesh.instanceMatrix.array;
      for (let i = 0; i < list.length; i++) arr.set(list[i].m, i * 16);
      if (p.color) {
        const ca = p.mesh.instanceColor.array;
        for (let i = 0; i < list.length; i++) { const t = list[i].tint ?? 1; col.setRGB(t, t * (0.97 + 0.06 * (t - 1)), t * 0.95); ca[i * 3] = col.r; ca[i * 3 + 1] = col.g; ca[i * 3 + 2] = col.b; }
        p.mesh.instanceColor.needsUpdate = true;
      }
      p.mesh.count = list.length;
      p.mesh.instanceMatrix.needsUpdate = true;
      instances += list.length;
    }
    return instances;
  }
  return { group, pools, rebuild };
}
