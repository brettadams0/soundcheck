/** Deterministic Mulberry32 PRNG and FNV-1a string hash for repeatable demo data and sleeve art. */

export function hashString(input: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function createPrng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function pickOne<T>(items: readonly T[], rng: () => number): T {
  const idx = Math.floor(rng() * items.length);
  return items[Math.min(idx, items.length - 1)]!;
}

export function pickWeighted<T>(items: readonly { item: T; weight: number }[], rng: () => number): T {
  const total = items.reduce((acc, entry) => acc + entry.weight, 0);
  let target = rng() * total;
  for (const entry of items) {
    target -= entry.weight;
    if (target <= 0) return entry.item;
  }
  return items[items.length - 1]!.item;
}
