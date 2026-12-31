// =============================================================================
// PlayStake — Knockout brackets (pure)
// =============================================================================
// Builds a random single-elimination bracket for 2 to 64 players. When the numbers don't fill a bracket (say 11 players in a bracket of
// 16), the spare places are byes: one per first-round match at most, spread
// evenly, and who gets one is part of the random draw.
// =============================================================================

import { SeededRandom, seededShuffle } from "@/lib/draws/random";
import { MAX_PLAYERS, MIN_PLAYERS, bracketSize, nextPlace } from "./rounds";

export interface BracketMatch {
  round: number;
  position: number;
  playerAId: string | null;
  playerBId: string | null;
  winnerId: string | null;
  bye: boolean;
}

/** 0..count-1 in an order that spreads neighbours apart: 0, 4, 2, 6, 1, 5, 3, 7. */
function spreadOrder(count: number): number[] {
  let order = [0];
  while (order.length < count) order = [...order.map((n) => n * 2), ...order.map((n) => n * 2 + 1)];
  return order;
}

export function buildBracket(playerIds: readonly string[], seedHex: string): BracketMatch[] {
  if (playerIds.length < MIN_PLAYERS || playerIds.length > MAX_PLAYERS) {
    throw new Error(`A bracket needs ${MIN_PLAYERS} to ${MAX_PLAYERS} players`);
  }
  const queue = seededShuffle(playerIds, new SeededRandom(seedHex));
  const size = bracketSize(queue.length);
  const byes = new Set(spreadOrder(size / 2).slice(0, size - queue.length));

  const matches: BracketMatch[] = [];
  for (let count = size / 2, round = 1; count >= 1; count /= 2, round += 1) {
    for (let position = 0; position < count; position += 1) {
      const bye = round === 1 && byes.has(position);
      const playerAId = round === 1 ? queue.shift()! : null;
      const playerBId = round === 1 && !bye ? queue.shift()! : null;
      matches.push({ round, position, playerAId, playerBId, winnerId: bye ? playerAId : null, bye });
    }
  }
  for (const match of matches.filter((m) => m.bye)) {
    const next = nextPlace(match.round, match.position);
    const target = matches.find((m) => m.round === next.round && m.position === next.position);
    if (target) target[next.slot === "A" ? "playerAId" : "playerBId"] = match.winnerId;
  }
  return matches;
}
