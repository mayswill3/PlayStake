'use client';

// The live part of /weekly-draw: countdown, entry, your matches, results.

import { useState } from 'react';
import Link from 'next/link';
import { CheckCircle2, Circle, Gift, RefreshCw } from 'lucide-react';
import { PSButton } from '@/components/ui/playstake/PSButton';
import { Skeleton } from '@/components/ui/Skeleton';
import type { DrawGameChoice } from '../../../generated/prisma/enums';
import { DrawMatchCard } from './DrawMatchCard';
import { DrawResults } from './DrawResults';
import {
  Countdown,
  GAME_CHOICES,
  formatPrize,
  gameChoiceLabel,
  londonTime,
  useDrawData,
  useServerClock,
  type DrawPageData,
} from './shared';

const box =
  'rounded-2xl border border-[var(--ps-border-light)] bg-ps-paper-elevated p-5 dark:border-[var(--ps-border-dark)] dark:bg-ps-ink-3 sm:p-6';
const muted = 'text-ps-muted dark:text-ps-muted-on-dark';
const RETURN = encodeURIComponent('/weekly-draw');

function Requirement({ met, children }: { met: boolean; children: React.ReactNode }) {
  return (
    <li className="flex items-start gap-2 text-sm">
      {met ? (
        <CheckCircle2 size={18} className="mt-0.5 shrink-0 text-ps-lime-strong dark:text-ps-lime" aria-hidden="true" />
      ) : (
        <Circle size={18} className={`mt-0.5 shrink-0 ${muted}`} aria-hidden="true" />
      )}
      <span>
        <span className="sr-only">{met ? 'Done: ' : 'To do: '}</span>
        {children}
      </span>
    </li>
  );
}

function EntryForm({ data, onEntered }: { data: DrawPageData; onEntered: () => void }) {
  const [choice, setChoice] = useState<DrawGameChoice>('EITHER');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const req = data.me!.requirements;
  const ready = req.idVerified && req.kickConnected;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const res = await fetch('/api/draws/current/enter', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ gameChoice: choice }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        setError(body.error || 'Your entry didn’t go through. Please try again.');
        return;
      }
      onEntered();
    } catch {
      setError('Network problem. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      {/* Steps to enter. FUTURE: a skill test, and a payment step for a paid
          route, would slot in here before the confirm button. */}
      <ul className="space-y-2">
        <Requirement met={req.idVerified}>
          ID verified (21+, living in Great Britain){' '}
          {!req.idVerified && (
            <Link href="/verification" className="font-semibold underline underline-offset-2">
              Verify now
            </Link>
          )}
        </Requirement>
        <Requirement met={req.kickConnected}>
          Kick channel connected, as every match is played live on Kick{' '}
          {!req.kickConnected && (
            <Link href="/settings" className="font-semibold underline underline-offset-2">
              Connect in Settings
            </Link>
          )}
        </Requirement>
      </ul>

      <fieldset>
        <legend className="mb-2 text-sm font-semibold">Which game do you want to play?</legend>
        <div className="grid gap-2 sm:grid-cols-3">
          {GAME_CHOICES.map((option) => (
            <label
              key={option.value}
              className={`flex min-h-[44px] cursor-pointer flex-col rounded-xl border px-3 py-2.5 text-sm transition-colors ${
                choice === option.value
                  ? 'border-ps-lime bg-ps-lime/10'
                  : 'border-[var(--ps-border-light)] hover:border-ps-lime/60 dark:border-[var(--ps-border-dark)]'
              }`}
            >
              <span className="flex items-center gap-2 font-semibold">
                <input
                  type="radio"
                  name="gameChoice"
                  value={option.value}
                  checked={choice === option.value}
                  onChange={() => setChoice(option.value)}
                  className="h-4 w-4 accent-ps-lime"
                />
                {option.label}
              </span>
              <span className={`mt-0.5 pl-6 text-xs ${muted}`}>{option.hint}</span>
            </label>
          ))}
        </div>
      </fieldset>

      <PSButton type="submit" size="lg" loading={busy} disabled={!ready || busy} fullWidth>
        Enter free
      </PSButton>
      <p className={`text-xs ${muted}`}>
        Free to enter. You never stake, deposit or buy anything to enter or to play.
      </p>
      {error && (
        <p role="alert" className="text-sm text-ps-error">
          {error}
        </p>
      )}
    </form>
  );
}

export function DrawPanel() {
  const { data, error, loading, refresh } = useDrawData(15_000);
  const now = useServerClock(data?.serverNow);

  if (loading && !data) {
    return (
      <div className={box} aria-busy="true" aria-label="Loading the weekly draw">
        <Skeleton className="h-6 w-48" />
        <Skeleton className="mt-4 h-20 w-full" />
        <Skeleton className="mt-4 h-12 w-full" />
      </div>
    );
  }

  if (!data) {
    return (
      <div className={box} role="alert">
        <p className="font-semibold">The weekly draw couldn&apos;t load.</p>
        <p className={`mt-1 text-sm ${muted}`}>Check your connection and try again.</p>
        <PSButton variant="secondary" size="sm" className="mt-3" icon={<RefreshCw size={14} />} onClick={() => void refresh()}>
          Try again
        </PSButton>
      </div>
    );
  }

  const { draw, me, latestResults } = data;
  const closesAt = Date.parse(draw.closesAt);
  const open = draw.open && (now === null || now < closesAt);
  const entry = me?.entry ?? null;

  return (
    <div className="space-y-6">
      {error && (
        <p className={`text-xs ${muted}`} role="status">
          Couldn&apos;t refresh just now; showing the last update.
        </p>
      )}

      <div id="enter" className={`${box} scroll-mt-24`}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.16em] text-ps-lime-strong dark:text-ps-lime">
              This week
            </p>
            <h2 className="mt-1 font-display text-2xl font-extrabold tracking-tight">
              Play {draw.gamesPerMatch} games for {formatPrize(draw.prizePence)}
            </h2>
            <p className={`mt-1 text-sm ${muted}`}>
              Up to {draw.maxMatches} pairs drawn · {draw.entryCount} {draw.entryCount === 1 ? 'person has' : 'people have'}{' '}
              entered
            </p>
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-ps-lime/15 px-3 py-1 text-xs font-bold uppercase tracking-[0.08em] text-ps-lime-strong dark:text-ps-lime">
            <Gift size={14} aria-hidden="true" /> Free entry
          </span>
        </div>

        <div className="mt-5">
          {open ? (
            <Countdown target={draw.closesAt} now={now} label="Entries close" />
          ) : draw.status === 'OPEN' ? (
            <p className="rounded-xl bg-ps-lime/10 p-4 text-sm font-semibold">
              Draw closed, results soon. Next week&apos;s entries open Monday at 00:00 (UK time).
            </p>
          ) : (
            <p className="rounded-xl bg-ps-lime/10 p-4 text-sm">
              <span className="font-semibold">This week&apos;s draw has run.</span> Entries for next week open at{' '}
              {londonTime(data.nextDraw.weekStart)} and close {londonTime(data.nextDraw.closesAt)} (UK time).
            </p>
          )}
        </div>

        <div className="mt-6 border-t border-[var(--ps-border-light)] pt-5 dark:border-[var(--ps-border-dark)]">
          {!me ? (
            <div className="space-y-3">
              <p className="text-sm">Sign up or log in to enter. It&apos;s free, and you&apos;ll come straight back here.</p>
              <div className="flex flex-wrap gap-2">
                <Link
                  href={`/register?next=${RETURN}`}
                  className="inline-flex min-h-[44px] items-center rounded-lg bg-ps-lime px-6 text-sm font-bold text-ps-ink hover:bg-ps-lime-strong"
                >
                  Sign up free
                </Link>
                <Link
                  href={`/login?next=${RETURN}`}
                  className="inline-flex min-h-[44px] items-center rounded-lg border border-[var(--ps-border-light)] px-6 text-sm font-semibold hover:border-ps-lime dark:border-[var(--ps-border-dark)]"
                >
                  Log in
                </Link>
              </div>
            </div>
          ) : entry ? (
            <div className="flex items-start gap-3">
              <CheckCircle2 size={22} className="mt-0.5 shrink-0 text-ps-lime-strong dark:text-ps-lime" aria-hidden="true" />
              <div>
                <p className="font-semibold">
                  {entry.excluded ? 'Your entry was left out of this draw' : "You're in this week's draw"}
                </p>
                <p className={`text-sm ${muted}`}>
                  {entry.excluded
                    ? "When the draw ran you weren't able to play (for example, your account or ID check changed). Contact support if you think this is wrong."
                    : `Game: ${gameChoiceLabel(entry.gameChoice)}.${
                        entry.guaranteed ? ' You were carried over from last week, so you have a guaranteed place.' : ''
                      } We'll email you when the draw runs.`}
                </p>
              </div>
            </div>
          ) : open ? (
            <EntryForm data={data} onEntered={() => void refresh()} />
          ) : (
            <p className={`text-sm ${muted}`}>You didn&apos;t enter this week. Come back on Monday for the next draw.</p>
          )}
        </div>
      </div>

      {me && me.matches.length > 0 && (
        <div className="space-y-3">
          <h2 className="font-display text-xl font-bold">Your prize matches</h2>
          {me.matches.map((match) => (
            <DrawMatchCard
              key={match.id}
              match={match}
              now={now}
              matchRulesAccepted={me.requirements.matchRulesAccepted}
              onChanged={() => void refresh()}
            />
          ))}
        </div>
      )}

      <div id="results" className="scroll-mt-24">
        {latestResults ? (
          <DrawResults results={latestResults} thisWeek={latestResults.weekStart === draw.weekStart} />
        ) : (
          <p className={`text-sm ${muted}`}>No draws have run yet. The first results will appear here.</p>
        )}
      </div>
    </div>
  );
}
