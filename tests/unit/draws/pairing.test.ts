// Pairing drawn players within game pools.

import { describe, it, expect } from "vitest";
import { drawOrder, pairCandidates, type DrawCandidate } from "../../../src/lib/draws/pairing";
import { SeededRandom } from "../../../src/lib/draws/random";
import { DRAW_CONFIG } from "../../../src/lib/draws/config";
import type { DrawGameChoice } from "../../../generated/prisma/client";

const rng = () => new SeededRandom("c".repeat(64));

function candidate(id: string, choice: DrawGameChoice, guaranteed = false): DrawCandidate {
  return { entryId: `e-${id}`, userId: `u-${id}`, choice, guaranteed };
}

const FC = "EA_SPORTS_FC_27" as const;
const TK = "TEKKEN_8" as const;
const EITHER = "EITHER" as const;

describe("drawOrder", () => {
  it("puts guaranteed players first and keeps the shuffled order within each group", () => {
    const shuffled = [candidate("1", FC), candidate("2", FC, true), candidate("3", TK), candidate("4", TK, true)];
    expect(drawOrder(shuffled).map((c) => c.userId)).toEqual(["u-2", "u-4", "u-1", "u-3"]);
  });
});

describe("pairCandidates", () => {
  it("pairs players who chose the same game", () => {
    const result = pairCandidates(
      [candidate("1", FC), candidate("2", TK), candidate("3", FC), candidate("4", TK)],
      5,
      rng(),
    );
    expect(result.pairs.map((p) => [p.gameType, p.playerA.userId, p.playerB.userId])).toEqual([
      ["ea-sports-fc-27", "u-1", "u-3"],
      ["tekken-8", "u-2", "u-4"],
    ]);
    expect(result.leftovers).toEqual([]);
    expect(result.capped).toBe(false);
  });

  it("leaves one player over from an odd number", () => {
    const result = pairCandidates([candidate("1", FC), candidate("2", FC), candidate("3", FC)], 5, rng());
    expect(result.pairs).toHaveLength(1);
    expect(result.leftovers.map((c) => c.userId)).toEqual(["u-3"]);
    expect(result.notDrawn).toEqual([]);
  });

  it("uses Either players to fill a gap in a game pool", () => {
    const result = pairCandidates([candidate("1", FC), candidate("2", TK), candidate("3", EITHER)], 5, rng());
    // The Either player takes whoever has waited longest: the FC player.
    expect(result.pairs).toHaveLength(1);
    expect(result.pairs[0]).toMatchObject({ gameType: "ea-sports-fc-27" });
    expect(result.pairs[0].playerA.userId).toBe("u-1");
    expect(result.pairs[0].playerB.userId).toBe("u-3");
    expect(result.leftovers.map((c) => c.userId)).toEqual(["u-2"]);
  });

  it("lets a waiting Either player take the next specific-game player", () => {
    const result = pairCandidates([candidate("1", EITHER), candidate("2", TK)], 5, rng());
    expect(result.pairs).toHaveLength(1);
    expect(result.pairs[0]).toMatchObject({ gameType: "tekken-8" });
  });

  it("pairs two Either players on a game picked by the seed, reproducibly", () => {
    const a = pairCandidates([candidate("1", EITHER), candidate("2", EITHER)], 5, rng());
    const b = pairCandidates([candidate("1", EITHER), candidate("2", EITHER)], 5, rng());
    expect(a.pairs).toHaveLength(1);
    expect(["ea-sports-fc-27", "tekken-8"]).toContain(a.pairs[0].gameType);
    expect(b.pairs[0].gameType).toBe(a.pairs[0].gameType);
  });

  it("leaves two players over when nobody bridges their games", () => {
    const result = pairCandidates([candidate("1", FC), candidate("2", TK)], 5, rng());
    expect(result.pairs).toEqual([]);
    expect(result.leftovers.map((c) => c.userId)).toEqual(["u-1", "u-2"]);
  });

  it("stops at the configured match cap; players never reached aren't drawn", () => {
    const cap = DRAW_CONFIG.maxMatchesPerDraw;
    const players = Array.from({ length: cap * 2 + 3 }, (_, i) => candidate(String(i + 1), FC));
    const result = pairCandidates(players, cap, rng());
    expect(result.pairs).toHaveLength(cap);
    expect(result.capped).toBe(true);
    expect(result.leftovers).toEqual([]);
    expect(result.notDrawn.map((c) => c.userId)).toEqual([`u-${cap * 2 + 1}`, `u-${cap * 2 + 2}`, `u-${cap * 2 + 3}`]);
  });

  it("still carries a player who was reached but had no opponent when the cap fills", () => {
    // Tekken player waits; FC players fill both match places.
    const players = [candidate("t", TK), ...Array.from({ length: 5 }, (_, i) => candidate(String(i), FC))];
    const result = pairCandidates(players, 2, rng());
    expect(result.pairs).toHaveLength(2);
    expect(result.leftovers.map((c) => c.userId)).toEqual(["u-t"]);
    expect(result.notDrawn.map((c) => c.userId)).toEqual(["u-4"]);
  });

  it("serves guaranteed players first once ordered", () => {
    const shuffled = [
      candidate("1", FC),
      candidate("2", FC),
      candidate("3", FC),
      candidate("g1", FC, true),
      candidate("g2", FC, true),
    ];
    const result = pairCandidates(drawOrder(shuffled), 1, rng());
    expect(result.pairs[0].playerA.userId).toBe("u-g1");
    expect(result.pairs[0].playerB.userId).toBe("u-g2");
  });

  it("never pairs a player with themselves", () => {
    for (let s = 0; s < 200; s += 1) {
      const choices: DrawGameChoice[] = [FC, TK, EITHER];
      const players = Array.from({ length: 11 }, (_, i) => candidate(String(i), choices[(i * 7 + s) % 3]));
      const result = pairCandidates(players, 5, new SeededRandom(s.toString(16).padStart(64, "0")));
      for (const pair of result.pairs) {
        expect(pair.playerA.userId).not.toBe(pair.playerB.userId);
      }
      const everyone = [
        ...result.pairs.flatMap((p) => [p.playerA.userId, p.playerB.userId]),
        ...result.leftovers.map((c) => c.userId),
        ...result.notDrawn.map((c) => c.userId),
      ];
      // Everyone accounted for exactly once.
      expect(everyone.sort()).toEqual(players.map((c) => c.userId).sort());
    }
  });

  it("refuses a list with the same user twice", () => {
    expect(() => pairCandidates([candidate("1", FC), { ...candidate("1", FC), entryId: "other" }], 5, rng())).toThrow(
      /appears twice/,
    );
  });
});
