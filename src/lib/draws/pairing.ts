// =============================================================================
// PlayStake — Pairing drawn players (pure, no database)
// =============================================================================
// Input: the entrants in their final draw order (carried-over players first,
// then everyone else, each group in seeded-shuffle order).
//
// Walk the list once. Each entrant is paired with the earliest player still
// waiting who can play the same game:
//
//   - chose a game      → someone waiting for that game, else someone waiting
//                          who chose Either; otherwise they wait.
//   - chose Either      → whoever has waited longest for a specific game; if
//                          nobody is, another Either player (the game is then
//                          picked with the draw's seeded generator).
//
// Pairing stops when the match cap is reached. This leaves at most two people
// unpaired when the cap isn't hit (one waiting for each game, with no Either
// player to bridge them), which is as few as any pairing can manage.
//
// Who's left over:
//   - reached in the order but no opponent (an odd number, or nobody else for
//     their game): a leftover, with a guaranteed place next week;
//   - not reached because the match cap filled first: simply not drawn this
//     week, like any draw with more entrants than prizes. No guarantee.
// =============================================================================

import type { DrawGameChoice } from "../../../generated/prisma/client";
import type { StreamGameType } from "@/lib/games/catalogue";
import type { SeededRandom } from "./random";

export interface DrawCandidate {
  entryId: string;
  userId: string;
  choice: DrawGameChoice;
  guaranteed: boolean;
}

export interface DrawPair {
  /** 1-based, in the order pairs were made. */
  position: number;
  gameType: StreamGameType;
  /** The earlier of the two in the draw order. */
  playerA: DrawCandidate;
  playerB: DrawCandidate;
}

export interface PairingResult {
  pairs: DrawPair[];
  /** Reached in the draw order but no opponent: guaranteed a place next week. */
  leftovers: DrawCandidate[];
  /** Not reached because the match cap filled first: not drawn this week. */
  notDrawn: DrawCandidate[];
  capped: boolean;
}

/** The game a choice maps to; null for Either. */
export function gameForChoice(choice: DrawGameChoice): StreamGameType | null {
  if (choice === "EA_SPORTS_FC_27") return "ea-sports-fc-27";
  if (choice === "TEKKEN_8") return "tekken-8";
  return null;
}

/** Carried-over players first, each group keeping its shuffled order. */
export function drawOrder<T extends { guaranteed: boolean }>(shuffled: readonly T[]): T[] {
  return [...shuffled.filter((c) => c.guaranteed), ...shuffled.filter((c) => !c.guaranteed)];
}

interface Waiting {
  candidate: DrawCandidate;
  order: number;
}

export function pairCandidates(
  ordered: readonly DrawCandidate[],
  maxMatches: number,
  rng: SeededRandom,
): PairingResult {
  const seen = new Set<string>();
  for (const candidate of ordered) {
    if (seen.has(candidate.userId)) {
      throw new Error(`Player ${candidate.userId} appears twice in one draw`);
    }
    seen.add(candidate.userId);
  }

  const waiting: Record<StreamGameType, Waiting[]> = { "ea-sports-fc-27": [], "tekken-8": [] };
  const waitingEither: Waiting[] = [];
  const pairs: DrawPair[] = [];

  const makePair = (first: Waiting, second: DrawCandidate, gameType: StreamGameType) => {
    if (first.candidate.userId === second.userId) {
      throw new Error("A player can't be paired with themselves");
    }
    pairs.push({ position: pairs.length + 1, gameType, playerA: first.candidate, playerB: second });
  };

  let index = 0;
  for (; index < ordered.length && pairs.length < maxMatches; index += 1) {
    const candidate = ordered[index];
    const game = gameForChoice(candidate.choice);

    if (game) {
      const opponent = waiting[game].shift() ?? waitingEither.shift();
      if (opponent) makePair(opponent, candidate, game);
      else waiting[game].push({ candidate, order: index });
      continue;
    }

    // Either: take whoever has waited longest for a specific game.
    const fc = waiting["ea-sports-fc-27"][0];
    const tekken = waiting["tekken-8"][0];
    const pick: StreamGameType | null =
      fc && tekken ? (fc.order < tekken.order ? "ea-sports-fc-27" : "tekken-8") : fc ? "ea-sports-fc-27" : tekken ? "tekken-8" : null;
    if (pick) {
      makePair(waiting[pick].shift()!, candidate, pick);
      continue;
    }
    const other = waitingEither.shift();
    if (other) {
      const coin: StreamGameType = rng.int(2) === 0 ? "ea-sports-fc-27" : "tekken-8";
      makePair(other, candidate, coin);
      continue;
    }
    waitingEither.push({ candidate, order: index });
  }

  const unpaired = [
    ...waiting["ea-sports-fc-27"],
    ...waiting["tekken-8"],
    ...waitingEither,
  ]
    .sort((a, b) => a.order - b.order)
    .map((w) => w.candidate);
  // Reached in the draw order but left without an opponent (at most one per
  // game pool, plus possibly one Either): carried over with a guarantee.
  // Never reached because the match cap filled first: simply not drawn.
  const notDrawn = ordered.slice(index);
  return { pairs, leftovers: unpaired, notDrawn, capped: notDrawn.length > 0 };
}
