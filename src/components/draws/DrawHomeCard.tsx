'use client';

// Homepage card for the free weekly draw. Loads on the client so the homepage
// itself stays static; the countdown runs on server time.

import Link from 'next/link';
import { ChevronRight, Gift } from 'lucide-react';
import { Skeleton } from '@/components/ui/Skeleton';
import { prizeWithdrawalNote } from '@/lib/payouts';
import { DrawResults } from './DrawResults';
import { Countdown, formatPrize, useDrawData, useServerClock } from './shared';

const muted = 'text-ps-muted dark:text-ps-muted-on-dark';

export function DrawHomeCard() {
  const { data, loading } = useDrawData(60_000);
  const now = useServerClock(data?.serverNow);

  return (
    <section
      id="weekly-draw"
      aria-labelledby="weekly-draw-title"
      className="scroll-mt-20 border-b border-[var(--ps-border-light)] dark:border-[var(--ps-border-dark)]"
    >
      <div className="mx-auto max-w-7xl px-4 py-14 sm:px-6 lg:px-8">
        <div className="overflow-hidden rounded-[var(--ps-radius-lg)] border border-[var(--ps-border-light)] bg-gradient-to-br from-ps-lime/15 via-ps-paper-elevated to-ps-cyan/10 p-6 dark:border-[var(--ps-border-dark)] dark:via-ps-ink-2 sm:p-8">
          <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,420px)] lg:items-center">
            <div>
              <p className="inline-flex items-center gap-1.5 rounded-full bg-ps-lime/20 px-3 py-1 text-xs font-bold uppercase tracking-[0.1em] text-ps-lime-strong dark:text-ps-lime">
                <Gift size={14} aria-hidden="true" /> Free weekly draw
              </p>
              <h2 id="weekly-draw-title" className="mt-3 font-display text-3xl font-extrabold tracking-tight sm:text-4xl">
                {data ? `Play ${data.draw.gamesPerMatch} games for ${formatPrize(data.draw.prizePence)}` : 'Free weekly prize draw'}
              </h2>
              <p className={`mt-3 max-w-xl text-sm leading-6 sm:text-base ${muted}`}>
                Enter free. Each Sunday we draw pairs of players to go head to head, live on Kick with a PlayStake
                referee. Win more games to take the prize, paid by PlayStake. No stake, no deposit, no purchase.
              </p>
              <p className={`mt-2 text-xs ${muted}`}>21+ · ID verified · Great Britain only · One entry per week</p>
              <p className={`mt-1 text-xs ${muted}`}>{prizeWithdrawalNote()}</p>
            </div>

            <div className="rounded-xl border border-[var(--ps-border-light)] bg-white/80 p-5 dark:border-[var(--ps-border-dark)] dark:bg-ps-ink/80">
              {loading && !data ? (
                <div aria-busy="true" aria-label="Loading the weekly draw">
                  <Skeleton className="h-16 w-full" />
                  <Skeleton className="mt-4 h-11 w-full" />
                </div>
              ) : !data ? (
                <div>
                  <p className="text-sm">The draw details couldn&apos;t load just now.</p>
                  <Link href="/weekly-draw" className="mt-3 inline-flex items-center gap-1 text-sm font-semibold hover:underline">
                    Go to the weekly draw <ChevronRight size={16} aria-hidden="true" />
                  </Link>
                </div>
              ) : data.draw.open && (now === null || now < Date.parse(data.draw.closesAt)) ? (
                <div>
                  <Countdown target={data.draw.closesAt} now={now} label="Entries close" />
                  <p className="mt-3 text-sm">
                    <span className="font-semibold">{data.draw.entryCount}</span>{' '}
                    {data.draw.entryCount === 1 ? 'person has' : 'people have'} entered this week
                  </p>
                  <Link
                    href={data.me?.entry ? '/weekly-draw' : '/weekly-draw#enter'}
                    className="mt-4 flex min-h-[48px] w-full items-center justify-center rounded-lg bg-ps-lime px-6 text-base font-bold text-ps-ink transition hover:bg-ps-lime-strong"
                  >
                    {data.me?.entry ? "You're in: view the draw" : 'Enter free'}
                  </Link>
                </div>
              ) : (
                <div className="space-y-4">
                  {data.draw.status === 'OPEN' && (
                    <p className="font-display text-lg font-bold">Draw closed, results soon</p>
                  )}
                  {data.latestResults ? (
                    <DrawResults
                      results={data.latestResults}
                      thisWeek={data.latestResults.weekStart === data.draw.weekStart}
                    />
                  ) : null}
                  <Link href="/weekly-draw" className="inline-flex items-center gap-1 text-sm font-semibold hover:underline">
                    See the weekly draw <ChevronRight size={16} aria-hidden="true" />
                  </Link>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
