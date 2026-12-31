// Bracket arithmetic with no server-only imports, so browser code can use it.

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 64;

export function bracketSize(players: number): number {
  let size = 2;
  while (size < players) size *= 2;
  return size;
}

/** Where the winner of a match goes next. */
export function nextPlace(round: number, position: number) {
  return { round: round + 1, position: Math.floor(position / 2), slot: position % 2 === 0 ? ("A" as const) : ("B" as const) };
}

/** "Final", "Semi-finals", "Quarter-finals", "Last 16"... */
export function roundName(round: number, totalRounds: number): string {
  const left = 2 ** (totalRounds - round + 1);
  if (left === 2) return "Final";
  if (left === 4) return "Semi-finals";
  if (left === 8) return "Quarter-finals";
  return `Last ${left}`;
}
