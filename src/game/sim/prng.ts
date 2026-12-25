export type RngStream = "terrain" | "traffic" | "hazard" | "visual";

const STREAM_SALT: Record<RngStream, number> = {
  terrain: 0x9e3779b9,
  traffic: 0x85ebca6b,
  hazard: 0xc2b2ae35,
  visual: 0x27d4eb2f,
};

export function u32(n: number): number {
  return n >>> 0;
}

export function mixSeed(seed: number, salt: number): number {
  let x = (u32(seed) ^ u32(salt)) >>> 0;
  x = Math.imul(x ^ (x >>> 16), 0x7feb352d);
  x = Math.imul(x ^ (x >>> 15), 0x846ca68b);
  x = (x ^ (x >>> 16)) >>> 0;
  return x === 0 ? 0xa341316c : x;
}

export function streamSeed(seed: number, stream: RngStream, extra = 0): number {
  return mixSeed(seed, STREAM_SALT[stream] ^ Math.imul(extra + 1, 0x9e3779b1));
}

export class Rng {
  state: number;

  constructor(seed: number) {
    this.state = u32(seed) === 0 ? 0xa341316c : u32(seed);
  }

  nextU32(): number {
    let x = this.state >>> 0;
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    this.state = x >>> 0;
    if (this.state === 0) this.state = 0xa341316c;
    return this.state;
  }

  nextInt(maxExclusive: number): number {
    if (maxExclusive <= 0) return 0;
    return this.nextU32() % maxExclusive;
  }

  nextRange(minInclusive: number, maxInclusive: number): number {
    const span = maxInclusive - minInclusive + 1;
    return minInclusive + this.nextInt(span);
  }

  chance(numer: number, denom: number): boolean {
    if (denom <= 0) return false;
    return this.nextInt(denom) < numer;
  }
}
