'use client';

// In-app notice for a player with a prize match to play: shown on the
// dashboard and the Challenges page. Renders nothing for everyone else.

import Link from 'next/link';
import { Trophy } from 'lucide-react';
import { DrawMatchCard } from './DrawMatchCard';
import { useDrawData, useServerClock } from './shared';

export function DrawMatchesNotice() {
  const { data, refresh } = useDrawData(15_000);
  const now = useServerClock(data?.serverNow);
  const me = data?.me;
  if (!me || me.matches.length === 0) return null;

  return (
    <section aria-labelledby="prize-matches-title" className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2
          id="prize-matches-title"
          className="flex items-center gap-2 font-display text-lg font-semibold text-ps-text dark:text-ps-text-on-dark"
        >
          <Trophy size={18} className="text-ps-lime-strong dark:text-ps-lime" aria-hidden="true" />
          {me.matches.length === 1 ? 'You have a prize match to play' : 'You have prize matches to play'}
        </h2>
        <Link href="/weekly-draw" className="text-sm font-semibold hover:underline">
          About the weekly draw
        </Link>
      </div>
      {me.matches.map((match) => (
        <DrawMatchCard
          key={match.id}
          match={match}
          now={now}
          matchRulesAccepted={me.requirements.matchRulesAccepted}
          onChanged={() => void refresh()}
        />
      ))}
    </section>
  );
}
