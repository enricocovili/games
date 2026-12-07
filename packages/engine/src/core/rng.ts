/** mulberry32: small, fast, seedable. State is a single uint32 so it fits in game state. */
export function nextRand(state: number): [number, number] {
  let t = (state + 0x6d2b79f5) >>> 0;
  let r = Math.imul(t ^ (t >>> 15), t | 1);
  r ^= r + Math.imul(r ^ (r >>> 7), r | 61);
  const value = ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  return [value, t];
}

/** Stateful wrapper for code that just needs random numbers. */
export function makeRand(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    const [v, n] = nextRand(s);
    s = n;
    return v;
  };
}

/** Shuffle a copy of `arr`, returning [shuffled, newRngState]. */
export function shuffle<T>(arr: readonly T[], state: number): [T[], number] {
  const a = arr.slice();
  let s = state;
  for (let i = a.length - 1; i > 0; i--) {
    const [v, n] = nextRand(s);
    s = n;
    const j = Math.floor(v * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return [a, s];
}

export function randomSeed(): number {
  return (Math.random() * 4294967296) >>> 0;
}
