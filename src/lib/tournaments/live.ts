// =============================================================================
// PlayStake — Reading a tournament snapshot (pure, runs in the browser)
// =============================================================================

import { roundName } from "./rounds";
import type { MatchView, TournamentSnapshot } from "./views";

export interface Column {
  round: number;
  name: string;
  matches: MatchView[];
}

export const totalRounds = (s: TournamentSnapshot) => s.matches.reduce((max, m) => Math.max(max, m.round), 0);

export function columns(s: TournamentSnapshot): Column[] {
  const rounds = totalRounds(s);
  return Array.from({ length: rounds }, (_, i) => ({
    round: i + 1,
    name: roundName(i + 1, rounds),
    matches: s.matches.filter((m) => m.round === i + 1),
  }));
}

/** Matches with both players and no result: being played now, then waiting. */
export function matchQueue(s: TournamentSnapshot) {
  const ready = s.matches.filter((m) => m.a && m.b && !m.winner);
  return {
    playing: ready.filter((m) => m.calledAt).sort((x, y) => x.calledAt!.localeCompare(y.calledAt!)),
    waiting: ready.filter((m) => !m.calledAt),
  };
}

export function champion(s: TournamentSnapshot) {
  const final = s.matches[s.matches.length - 1];
  return s.tournament.status === "COMPLETED" && final?.winner ? { id: final.winner, final } : null;
}

export const resultsIn = (s: TournamentSnapshot) => s.matches.some((m) => m.winner && !m.bye);

/** "3–1", "2–2 (4–3 pens)" or "walkover", from the winner's side. */
export function scoreLine(m: MatchView): string {
  if (m.walkover) return "walkover";
  if (m.scoreA === null || m.scoreB === null) return "";
  const flip = m.winner === m.b;
  const pair = (a: number, b: number) => (flip ? `${b}–${a}` : `${a}–${b}`);
  const pens = m.pensA !== null && m.pensB !== null ? ` (${pair(m.pensA, m.pensB)} pens)` : "";
  return pair(m.scoreA, m.scoreB) + pens;
}

/** Most first-column matches that stay readable across a bar. */
export const SCREEN_ROWS = 8;

/**
 * Split the bracket into pages for the big screen. Rounds too big for one page
 * are shown a section at a time, and dropped once they've been played.
 */
export function screenPages(s: TournamentSnapshot): Column[][] {
  const all = columns(s);
  if (all.length === 0) return [];
  const current = all.findIndex((c) => c.matches.some((m) => !m.winner));
  const firstThatFits = all.findIndex((c) => c.matches.length <= SCREEN_ROWS);
  const from = current === -1 ? firstThatFits : Math.min(current, firstThatFits);
  const shown = all.slice(from);
  const pageCount = Math.max(1, shown[0].matches.length / SCREEN_ROWS);
  return Array.from({ length: pageCount }, (_, page) =>
    shown
      .map((c) => {
        const per = c.matches.length / pageCount;
        return { ...c, matches: per >= 1 ? c.matches.slice(page * per, (page + 1) * per) : [] };
      })
      .filter((c) => c.matches.length > 0),
  );
}
