// Seeded pseudo-random helpers for the simulation. No Math.random, no clock, no dependency.
// Same seed gives the same stream, so a rehearsal can be reproduced from its stored seed.

/** mulberry32: 32-bit state generator returning uniform values in [0, 1). The seed is folded with `>>> 0`. */
export function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Derive a child seed from (seed, index, salt) with an integer mix (murmur3-style finalizer).
 * shortcut: seeds are folded to 32 bits; the sim_personas column is bigint but only 2^32 distinct streams exist. Widen if the owner needs more.
 */
export function deriveSeed(seed: number, index: number, salt: number): number {
  let h = seed >>> 0;
  for (const part of [index >>> 0, salt >>> 0]) {
    h = Math.imul(h ^ part, 0x85ebca6b) >>> 0;
    h ^= h >>> 13;
    h = Math.imul(h, 0xc2b2ae35) >>> 0;
    h ^= h >>> 16;
    h >>>= 0;
  }
  return h;
}

/** Box-Muller transform: two independent standard normal values from two uniforms. `u1 = 1 - next()` lies in (0, 1], so `log` is finite. */
export function normalPair(next: () => number): [number, number] {
  const u1 = 1 - next();
  const u2 = next();
  const radius = Math.sqrt(-2 * Math.log(u1));
  const angle = 2 * Math.PI * u2;
  return [radius * Math.cos(angle), radius * Math.sin(angle)];
}

/** Fisher-Yates shuffle on a copy; the input is not modified. */
export function shuffle<T>(items: readonly T[], next: () => number): T[] {
  const out = items.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(next() * (i + 1));
    const tmp = out[i] as T;
    out[i] = out[j] as T;
    out[j] = tmp;
  }
  return out;
}
