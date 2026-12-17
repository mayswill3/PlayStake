'use client';

// Shared pieces for the weekly draw UI: data loading, a clock that runs on
// server time, the countdown, and money formatting.

import { useCallback, useEffect, useRef, useState } from 'react';
import type { DrawGameChoice } from '../../../generated/prisma/enums';
import type { DrawPageData } from '@/lib/draws/views';
import { formatLondonDateTime } from '@/lib/draws/london-time';

export type { DrawPageData };
export type MyDrawMatch = NonNullable<DrawPageData['me']>['matches'][number];

export const GAME_CHOICES: Array<{ value: DrawGameChoice; label: string; hint: string }> = [
  { value: 'EA_SPORTS_FC_27', label: 'EA SPORTS FC 27', hint: 'Only drawn against FC players' },
  { value: 'TEKKEN_8', label: 'Tekken 8', hint: 'Only drawn against Tekken players' },
  { value: 'EITHER', label: 'Either', hint: 'Fills a gap in either game' },
];

export function gameChoiceLabel(choice: DrawGameChoice): string {
  return GAME_CHOICES.find((c) => c.value === choice)?.label ?? choice;
}

/** "£50", or "£12.50" when there are pence. */
export function formatPrize(pence: number): string {
  return pence % 100 === 0 ? `£${pence / 100}` : `£${(pence / 100).toFixed(2)}`;
}

export function londonTime(iso: string): string {
  return formatLondonDateTime(new Date(iso));
}

/**
 * GET /api/draws/current. Refetches every `pollMs` (when given) while the tab
 * is visible, and on demand via refresh().
 */
export function useDrawData(pollMs?: number) {
  const [data, setData] = useState<DrawPageData | null>(null);
  const [error, setError] = useState(false);
  const [loading, setLoading] = useState(true);
  const mounted = useRef(true);

  const refresh = useCallback(async () => {
    try {
      const res = await fetch('/api/draws/current', { cache: 'no-store' });
      if (!res.ok) throw new Error(String(res.status));
      const body = (await res.json()) as DrawPageData;
      if (mounted.current) {
        setData(body);
        setError(false);
      }
    } catch {
      if (mounted.current) setError(true);
    } finally {
      if (mounted.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    mounted.current = true;
    void refresh();
    if (!pollMs) return () => { mounted.current = false; };
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void refresh();
    }, pollMs);
    return () => {
      mounted.current = false;
      window.clearInterval(timer);
    };
  }, [pollMs, refresh]);

  return { data, error, loading, refresh };
}

/**
 * The current time on the server's clock, ticking every second. The offset
 * from the device clock is taken from `serverNow` when it arrives, so a phone
 * with the wrong time still counts down to the right moment.
 */
export function useServerClock(serverNow: string | null | undefined): number | null {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    if (!serverNow) return;
    const offset = Date.parse(serverNow) - Date.now();
    const tick = () => setNow(Date.now() + offset);
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [serverNow]);
  return now;
}

function split(ms: number) {
  const total = Math.max(0, Math.floor(ms / 1000));
  return {
    days: Math.floor(total / 86_400),
    hours: Math.floor((total % 86_400) / 3600),
    minutes: Math.floor((total % 3600) / 60),
    seconds: total % 60,
  };
}

/** "4:07" for short waits, e.g. a start request expiring. */
export function formatShortWait(ms: number): string {
  const { minutes, seconds, hours, days } = split(ms);
  return `${days * 24 * 60 + hours * 60 + minutes}:${String(seconds).padStart(2, '0')}`;
}

/** Days, hours, minutes and seconds to `target`. Screen readers get the fixed closing time instead. */
export function Countdown({ target, now, label }: { target: string; now: number | null; label: string }) {
  const parts = now === null ? null : split(Date.parse(target) - now);
  const units: Array<[string, number | undefined]> = [
    ['days', parts?.days],
    ['hrs', parts?.hours],
    ['mins', parts?.minutes],
    ['secs', parts?.seconds],
  ];
  return (
    <div>
      <p className="sr-only">
        {label} {londonTime(target)}, UK time.
      </p>
      <div className="grid grid-cols-4 gap-2" aria-hidden="true">
        {units.map(([unit, value]) => (
          <div
            key={unit}
            className="rounded-lg border border-[var(--ps-border-light)] bg-white px-2 py-2 text-center dark:border-[var(--ps-border-dark)] dark:bg-ps-ink"
          >
            <span className="block font-display text-2xl font-extrabold tabular-nums sm:text-3xl">
              {value === undefined ? '--' : String(value).padStart(2, '0')}
            </span>
            <span className="text-[10px] font-semibold uppercase tracking-[0.12em] text-ps-muted dark:text-ps-muted-on-dark">
              {unit}
            </span>
          </div>
        ))}
      </div>
      <p className="mt-2 text-xs text-ps-muted dark:text-ps-muted-on-dark" aria-hidden="true">
        {label} {londonTime(target)} (UK time)
      </p>
    </div>
  );
}
