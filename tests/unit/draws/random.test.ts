// The draw's seeded generator and shuffle: re-runnable from the stored seed.

import { describe, it, expect } from "vitest";
import { SeededRandom, createDrawSeed, seededShuffle } from "../../../src/lib/draws/random";

const SEED = "a".repeat(64);

describe("createDrawSeed", () => {
  it("is 32 random bytes as hex", () => {
    const seed = createDrawSeed();
    expect(seed).toMatch(/^[0-9a-f]{64}$/);
    expect(createDrawSeed()).not.toBe(seed);
  });
});

describe("SeededRandom", () => {
  it("refuses a seed that isn't 32 bytes of hex", () => {
    expect(() => new SeededRandom("abc")).toThrow();
    expect(() => new SeededRandom("A".repeat(64))).toThrow();
  });

  it("gives the same numbers for the same seed", () => {
    const a = new SeededRandom(SEED);
    const b = new SeededRandom(SEED);
    const seqA = Array.from({ length: 50 }, () => a.int(1000));
    const seqB = Array.from({ length: 50 }, () => b.int(1000));
    expect(seqA).toEqual(seqB);
    const c = new SeededRandom("b".repeat(64));
    expect(Array.from({ length: 50 }, () => c.int(1000))).not.toEqual(seqA);
  });

  it("stays in range and reaches every value", () => {
    const rng = new SeededRandom(SEED);
    const seen = new Set<number>();
    for (let i = 0; i < 2000; i += 1) {
      const value = rng.int(7);
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThan(7);
      seen.add(value);
    }
    expect(seen.size).toBe(7);
  });

  it("rejects an invalid range", () => {
    const rng = new SeededRandom(SEED);
    expect(() => rng.int(0)).toThrow();
    expect(() => rng.int(1.5)).toThrow();
  });
});

describe("seededShuffle", () => {
  const items = Array.from({ length: 20 }, (_, i) => `entry-${i}`);

  it("is a permutation and doesn't change its input", () => {
    const copy = [...items];
    const shuffled = seededShuffle(items, new SeededRandom(SEED));
    expect(items).toEqual(copy);
    expect([...shuffled].sort()).toEqual([...items].sort());
    expect(shuffled).not.toEqual(items);
  });

  it("replays exactly from the stored seed", () => {
    const first = seededShuffle(items, new SeededRandom(SEED));
    const replay = seededShuffle(items, new SeededRandom(SEED));
    expect(replay).toEqual(first);
  });

  it("puts each item first about equally often", () => {
    const counts = new Map<string, number>();
    const small = ["a", "b", "c", "d"];
    for (let i = 0; i < 4000; i += 1) {
      const seed = i.toString(16).padStart(64, "0");
      const [head] = seededShuffle(small, new SeededRandom(seed));
      counts.set(head, (counts.get(head) ?? 0) + 1);
    }
    for (const item of small) {
      // Expected 1000 each; allow generous slack so the test is not flaky.
      expect(counts.get(item)).toBeGreaterThan(850);
      expect(counts.get(item)).toBeLessThan(1150);
    }
  });
});
