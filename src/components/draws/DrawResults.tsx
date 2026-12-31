'use client';

import type { DrawPageData } from './shared';

type Results = NonNullable<DrawPageData['latestResults']>;

const STATUS_TEXT: Record<string, string> = {
  SCHEDULED: 'To play',
  PENDING_START: 'To play',
  STARTED: 'Playing now',
  LAPSED: 'Not played',
  CANCELLED: 'Cancelled',
};

/** The matches from the latest draw that has run. */
export function DrawResults({ results, thisWeek }: { results: Results; thisWeek: boolean }) {
  const heading = thisWeek ? "This week's draw" : "Last week's draw";
  if (results.status === 'CANCELLED') {
    return (
      <div>
        <h3 className="font-display text-base font-bold">{heading}</h3>
        <p className="mt-1 text-sm text-ps-muted dark:text-ps-muted-on-dark">
          Fewer than two people entered, so the draw didn&apos;t run. Every entry moved to the next draw.
        </p>
      </div>
    );
  }
  return (
    <div>
      <h3 className="font-display text-base font-bold">{heading}</h3>
      {results.matches.length === 0 ? (
        <p className="mt-1 text-sm text-ps-muted dark:text-ps-muted-on-dark">No matches were drawn.</p>
      ) : (
        <ul className="mt-2 divide-y divide-[var(--ps-border-light)] rounded-xl border border-[var(--ps-border-light)] dark:divide-[var(--ps-border-dark)] dark:border-[var(--ps-border-dark)]">
          {results.matches.map((match, index) => (
            <li key={`${match.position ?? index}`} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm">
              <span className="min-w-0">
                <span className="font-semibold text-ps-text dark:text-ps-text-on-dark">
                  {match.playerA} vs {match.playerB}
                </span>
                <span className="block text-xs text-ps-muted dark:text-ps-muted-on-dark">{match.game}</span>
              </span>
              <span className="text-xs font-semibold uppercase tracking-[0.08em] text-ps-muted dark:text-ps-muted-on-dark">
                {match.status === 'PLAYED'
                  ? match.winner
                    ? `${match.winner} won`
                    : match.level
                      ? 'Level: prize split'
                      : 'Played'
                  : STATUS_TEXT[match.status] ?? match.status}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
