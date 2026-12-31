'use client';

// One prize match (from the weekly draw, or set up by PlayStake) for one of
// its players: who, which game, the deadline, and Start / Accept / Decline.

import { useState } from 'react';
import Link from 'next/link';
import { Swords, Trophy } from 'lucide-react';
import { PSButton } from '@/components/ui/playstake/PSButton';
import { StatusPill } from '@/components/ui/playstake/StatusPill';
import { formatPrize, formatShortWait, londonTime, type MyDrawMatch } from './shared';

interface Props {
  match: MyDrawMatch;
  /** Server-time clock from useServerClock. */
  now: number | null;
  /** Whether the player has accepted the current Match Rules. */
  matchRulesAccepted: boolean;
  onChanged: () => void;
}

function LiveDot({ live, label }: { live: boolean; label: string }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-xs text-ps-muted dark:text-ps-muted-on-dark">
      <span
        className={`h-2 w-2 rounded-full ${live ? 'bg-ps-lime' : 'bg-ps-muted/40 dark:bg-ps-muted-on-dark/40'}`}
        aria-hidden="true"
      />
      {label}: {live ? 'live' : 'offline'}
    </span>
  );
}

export function DrawMatchCard({ match, now, matchRulesAccepted, onChanged }: Props) {
  const [busy, setBusy] = useState<'start' | 'accept' | 'decline' | null>(null);
  const [error, setError] = useState('');
  const [acceptRules, setAcceptRules] = useState(false);
  const needsRules = !matchRulesAccepted;

  async function act(kind: 'start' | 'accept' | 'decline') {
    setBusy(kind);
    setError('');
    try {
      const url =
        kind === 'start' ? `/api/draws/matches/${match.id}/start` : `/api/draws/matches/${match.id}/respond`;
      const body =
        kind === 'start'
          ? { acceptMatchRules: acceptRules }
          : { response: kind === 'accept' ? 'ACCEPT' : 'DECLINE', acceptMatchRules: acceptRules };
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setError(data.error || 'That didn’t work. Please try again.');
      }
    } catch {
      setError('Network problem. Please try again.');
    } finally {
      setBusy(null);
      onChanged();
    }
  }

  const request = match.startRequest;
  const requestLeft = request && now !== null ? Date.parse(request.expiresAt) - now : null;
  const rulesBox = needsRules && (
    <label className="flex items-start gap-2 text-sm">
      <input
        type="checkbox"
        checked={acceptRules}
        onChange={(e) => setAcceptRules(e.target.checked)}
        className="mt-0.5 h-4 w-4 accent-ps-lime"
      />
      <span>
        I accept the{' '}
        <Link href="/match-rules" target="_blank" className="font-semibold underline underline-offset-2">
          Match Rules
        </Link>
      </span>
    </label>
  );

  return (
    <div className="rounded-xl border border-[var(--ps-border-light)] bg-white p-4 dark:border-[var(--ps-border-dark)] dark:bg-ps-ink-2 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-ps-lime-strong dark:text-ps-lime">
            {match.source === 'DRAW' ? 'Weekly draw' : 'Prize match'}
          </p>
          <p className="mt-1 flex items-center gap-2 font-display text-lg font-bold">
            <Swords size={18} aria-hidden="true" className="shrink-0" />
            <span className="truncate">You vs {match.opponent}</span>
          </p>
          <p className="mt-1 text-sm text-ps-muted dark:text-ps-muted-on-dark">
            {match.gameName} · {match.gamesPerMatch} games · win more of them to take the prize
          </p>
        </div>
        <div className="flex items-center gap-2 rounded-lg bg-ps-lime/15 px-3 py-1.5 font-display text-lg font-extrabold text-ps-lime-strong dark:text-ps-lime">
          <Trophy size={16} aria-hidden="true" />
          {formatPrize(match.prizePence)}
        </div>
      </div>

      <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1">
        <LiveDot live={match.live.me} label="You" />
        <LiveDot live={match.live.opponent} label={match.opponent} />
      </div>
      <p className="mt-2 text-xs text-ps-muted dark:text-ps-muted-on-dark">
        Play by {londonTime(match.playBy)} (UK time). You don&apos;t stake anything: PlayStake pays the prize.
      </p>

      <div className="mt-4 space-y-3">
        {match.status === 'STARTED' ? (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span className="inline-flex items-center gap-2 text-sm">
              <StatusPill status="live" label="MATCH ON" />A PlayStake referee is joining.
            </span>
            {match.betId && (
              <Link
                href={`/bets/${match.betId}`}
                className="inline-flex min-h-[44px] items-center rounded-lg bg-ps-lime px-4 text-sm font-bold text-ps-ink hover:bg-ps-lime-strong"
              >
                Open match
              </Link>
            )}
          </div>
        ) : request?.byMe ? (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span className="text-sm">
              Waiting for {match.opponent} to accept
              {requestLeft !== null && requestLeft > 0 ? ` · ${formatShortWait(requestLeft)} left` : ''}
            </span>
            <PSButton variant="ghost" size="sm" loading={busy === 'decline'} onClick={() => act('decline')}>
              Cancel
            </PSButton>
          </div>
        ) : request ? (
          <>
            <p className="text-sm font-semibold">
              {match.opponent} wants to start now
              {requestLeft !== null && requestLeft > 0 ? ` · ${formatShortWait(requestLeft)} left` : ''}
            </p>
            {rulesBox}
            <div className="flex flex-wrap gap-2">
              <PSButton
                loading={busy === 'accept'}
                disabled={busy !== null || (needsRules && !acceptRules)}
                onClick={() => act('accept')}
              >
                Accept and start
              </PSButton>
              <PSButton variant="ghost" loading={busy === 'decline'} disabled={busy !== null} onClick={() => act('decline')}>
                Not now
              </PSButton>
            </div>
          </>
        ) : (
          <>
            <p className="text-sm text-ps-muted dark:text-ps-muted-on-dark">
              Agree a time with {match.opponent}. When you&apos;re both live on Kick with {match.gameName} set as your
              game, press Start and they accept.
            </p>
            {rulesBox}
            <PSButton
              loading={busy === 'start'}
              disabled={busy !== null || (needsRules && !acceptRules)}
              onClick={() => act('start')}
            >
              Start match
            </PSButton>
          </>
        )}
        {error && (
          <p role="alert" className="text-sm text-ps-error">
            {error}
          </p>
        )}
      </div>
    </div>
  );
}
