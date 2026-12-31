import { describe, expect, it } from "vitest";
import { buildBracket } from "../../../src/lib/tournaments/bracket";
import { bracketSize, nextPlace, roundName } from "../../../src/lib/tournaments/rounds";
import { playerNameSchema } from "../../../src/lib/tournaments/schemas";

const seed = (n: number) => n.toString(16).padStart(64, "0");
const ids = (n: number) => Array.from({ length: n }, (_, i) => `p${i}`);

describe("buildBracket", () => {
  it("is a complete, playable bracket for every size from 2 to 64", () => {
    for (let n = 2; n <= 64; n += 1) {
      const matches = buildBracket(ids(n), seed(n));
      const size = bracketSize(n);
      const first = matches.filter((m) => m.round === 1);
      expect(matches).toHaveLength(size - 1);
      expect(first.flatMap((m) => [m.playerAId, m.playerBId]).filter(Boolean).sort()).toEqual(ids(n).sort());
      expect(first.filter((m) => m.bye)).toHaveLength(size - n);
      expect(first.every((m) => m.playerAId && (m.bye ? !m.playerBId : m.playerBId))).toBe(true);

      // Play it out: exactly n - 1 matches leave one winner.
      let played = 0;
      for (const match of matches) {
        if (!match.bye) {
          expect(match.playerAId && match.playerBId).toBeTruthy();
          match.winnerId = match.playerBId;
          played += 1;
          const next = nextPlace(match.round, match.position);
          const target = matches.find((m) => m.round === next.round && m.position === next.position);
          if (target) target[next.slot === "A" ? "playerAId" : "playerBId"] = match.winnerId;
        }
      }
      expect(played).toBe(n - 1);
    }
  });

  it("spreads byes across both halves", () => {
    const byes = buildBracket(ids(12), seed(1)).filter((m) => m.bye).map((m) => m.position);
    expect(byes.filter((p) => p < 4)).toHaveLength(2);
  });

  it("repeats from the same seed and changes with another", () => {
    expect(buildBracket(ids(16), seed(5))).toEqual(buildBracket(ids(16), seed(5)));
    expect(buildBracket(ids(16), seed(5))).not.toEqual(buildBracket(ids(16), seed(6)));
  });

  it("gives every player a similar chance of a bye", () => {
    const counts: Record<string, number> = {};
    for (let i = 0; i < 3000; i += 1) {
      for (const m of buildBracket(ids(6), seed(i)).filter((x) => x.bye)) counts[m.playerAId!] = (counts[m.playerAId!] ?? 0) + 1;
    }
    // 2 byes between 6 players: 1,000 each expected.
    for (const id of ids(6)) expect(Math.abs(counts[id] - 1000)).toBeLessThan(150);
  });

  it("refuses too few or too many players", () => {
    expect(() => buildBracket(ids(1), seed(1))).toThrow();
    expect(() => buildBracket(ids(65), seed(1))).toThrow();
  });
});

it("names the rounds", () => {
  expect([1, 2, 3, 4, 5, 6].map((r) => roundName(r, 6))).toEqual([
    "Last 64", "Last 32", "Last 16", "Quarter-finals", "Semi-finals", "Final",
  ]);
});

it("keeps links, emoji and invisible characters off the big screen", () => {
  for (const ok of ["Zoë", "Big Dave", "O'Neil_9", "Łukasz-7"]) expect(playerNameSchema.safeParse(ok).success, ok).toBe(true);
  for (const bad of ["a", "evil.com", "http://x", "😀😀", "x\u202Ey", "<b>hi</b>", "a".repeat(21)]) {
    expect(playerNameSchema.safeParse(bad).success, bad).toBe(false);
  }
});
