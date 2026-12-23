// src/core/rng.js -- OWNER D1. Seeded PRNG scheme (docs/SPEC.md "Seeds and RNG").
// Every random stream is derived from (world seed, key path). Never share one stream across subsystems,
// and never derive chunk content from a stream that depends on load order.

/** 32-bit string hash (cyrb53 folded to uint32). */
export function hashString(str) {
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (h1 ^ h2) >>> 0;
}

/** Stateless hash of integers to [0,1). Use for per-point decisions (e.g. hash01(seedNum, ix, iz, 7)). */
export function hash01(...ints) {
  let h = 0x9e3779b9;
  for (const v of ints) {
    h = Math.imul(h ^ (v | 0), 0x85ebca6b);
    h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); h ^= h >>> 16;
  }
  return (h >>> 0) / 4294967296;
}

export class Rng {
  constructor(seed32) { this.s = seed32 >>> 0; }
  /** mulberry32, [0,1) */
  next() {
    let t = (this.s = (this.s + 0x6d2b79f5) >>> 0);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  range(a, b) { return a + (b - a) * this.next(); }
  int(a, b) { return a + Math.floor(this.next() * (b - a + 1)); } // inclusive
  chance(p) { return this.next() < p; }
  pick(arr) { return arr[Math.floor(this.next() * arr.length)]; }
  normal() { const u = 1 - this.next(), v = this.next(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); }
  uint32() { return Math.floor(this.next() * 4294967296) >>> 0; }
  shuffle(arr) { for (let i = arr.length - 1; i > 0; i--) { const j = Math.floor(this.next() * (i + 1)); [arr[i], arr[j]] = [arr[j], arr[i]]; } return arr; }
}

/** Build the seed context: ctx.seed (string), ctx.seedNum (uint32), ctx.rngFor(...keys) -> new Rng. */
export function makeSeeding(seedStr) {
  const seed = String(seedStr);
  const seedNum = hashString(seed);
  const rngFor = (...keys) => new Rng(hashString(seed + '|' + keys.join('|')));
  return { seed, seedNum, rngFor };
}
