// =============================================================================
// PlayStake — Draw randomness you can check afterwards
// =============================================================================
// Each draw gets a fresh 32-byte seed from crypto.randomBytes (the operating
// system's secure random source). The shuffle draws its numbers from
// HMAC-SHA256(seed, counter), a deterministic generator in the style of
// HMAC_DRBG, so:
//
//   - nobody can predict or steer the order without the seed, and the seed
//     is only created at the moment the draw runs;
//   - anyone holding the stored seed and the stored starting order can run
//     seededShuffle again and get exactly the stored result.
//
// Integers come from rejection sampling, so every position is equally likely
// (no modulo bias).
// =============================================================================

import { createHmac, randomBytes } from "crypto";

export const DRAW_SEED_BYTES = 32;

/** A new draw seed, hex-encoded (64 characters). */
export function createDrawSeed(): string {
  return randomBytes(DRAW_SEED_BYTES).toString("hex");
}

export class SeededRandom {
  private readonly key: Buffer;
  private counter = 0;
  private pool: Buffer = Buffer.alloc(0);

  constructor(seedHex: string) {
    if (!/^[0-9a-f]{64}$/.test(seedHex)) {
      throw new Error("A draw seed must be 32 bytes of lowercase hex");
    }
    this.key = Buffer.from(seedHex, "hex");
  }

  private nextUint32(): number {
    if (this.pool.length < 4) {
      this.pool = createHmac("sha256", this.key)
        .update(`playstake-draw:${this.counter}`)
        .digest();
      this.counter += 1;
    }
    const value = this.pool.readUInt32BE(0);
    this.pool = this.pool.subarray(4);
    return value;
  }

  /** A uniformly random integer from 0 up to, not including, maxExclusive. */
  int(maxExclusive: number): number {
    if (!Number.isInteger(maxExclusive) || maxExclusive < 1 || maxExclusive > 2 ** 32) {
      throw new Error(`Invalid range for a random integer: ${maxExclusive}`);
    }
    // Largest multiple of maxExclusive below 2^32: values at or above it are
    // thrown away so the remainder is uniform.
    const limit = Math.floor(2 ** 32 / maxExclusive) * maxExclusive;
    let value = this.nextUint32();
    while (value >= limit) value = this.nextUint32();
    return value % maxExclusive;
  }
}

/** Fisher–Yates shuffle driven by the seeded generator. Returns a new array. */
export function seededShuffle<T>(items: readonly T[], rng: SeededRandom): T[] {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i -= 1) {
    const j = rng.int(i + 1);
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}
