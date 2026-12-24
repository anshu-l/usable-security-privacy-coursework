// 32-bit integer PRNGs. Everything is done with Math.imul and >>> so the
// stream is bit-identical on Hermes, V8 and any other engine; floats are only
// derived at the very end (nextFloat) from an exact 32-bit integer.

/** splitmix32 step generator, used only to expand a 32-bit seed into xoshiro state. */
export function splitmix32(seed: number): () => number {
  let state = seed | 0;
  return () => {
    state = (state + 0x9e3779b9) | 0;
    let z = state;
    z = Math.imul(z ^ (z >>> 16), 0x85ebca6b);
    z = Math.imul(z ^ (z >>> 13), 0xc2b2ae35);
    return (z ^ (z >>> 16)) >>> 0;
  };
}

export interface Prng {
  /** Next unsigned 32-bit integer. */
  nextU32(): number;
  /** Uniform in [0, 1) with 32 bits of resolution. */
  nextFloat(): number;
  /** Unbiased integer in [0, n) by rejection sampling, n in 1..2^32. */
  below(n: number): number;
}

const TWO32 = 4294967296;

/** xoshiro128** (Blackman & Vigna) seeded through splitmix32. */
export function xoshiro128ss(seed: number): Prng {
  const sm = splitmix32(seed);
  let s0 = sm() | 0;
  let s1 = sm() | 0;
  let s2 = sm() | 0;
  let s3 = sm() | 0;
  if ((s0 | s1 | s2 | s3) === 0) s0 = 1; // the all-zero state is a fixed point

  const nextU32 = (): number => {
    const x = Math.imul(s1, 5);
    const result = Math.imul((x << 7) | (x >>> 25), 9) >>> 0;
    const t = s1 << 9;
    s2 ^= s0;
    s3 ^= s1;
    s1 ^= s2;
    s0 ^= s3;
    s2 ^= t;
    s3 = (s3 << 11) | (s3 >>> 21);
    return result;
  };

  return {
    nextU32,
    nextFloat: () => nextU32() / TWO32,
    below(n: number): number {
      if (!(n >= 1 && n <= TWO32)) throw new RangeError('below(n): n out of range');
      const limit = TWO32 - (TWO32 % n);
      for (;;) {
        const r = nextU32();
        if (r < limit) return r % n;
      }
    },
  };
}

/** First `count` bits of the stream, MSB of each 32-bit word first. */
export function prngBits(seed: number, count: number): Uint8Array {
  const g = xoshiro128ss(seed);
  const out = new Uint8Array(count);
  let word = 0;
  for (let i = 0; i < count; i++) {
    if ((i & 31) === 0) word = g.nextU32();
    out[i] = (word >>> (31 - (i & 31))) & 1;
  }
  return out;
}

/** Seeded Fisher–Yates permutation of 0..n-1 (Durstenfeld, swapping from the top). */
export function seededPermutation(seed: number, n: number): Int32Array {
  const g = xoshiro128ss(seed);
  const p = new Int32Array(n);
  for (let i = 0; i < n; i++) p[i] = i;
  for (let i = n - 1; i > 0; i--) {
    const j = g.below(i + 1);
    const t = p[i];
    p[i] = p[j];
    p[j] = t;
  }
  return p;
}
