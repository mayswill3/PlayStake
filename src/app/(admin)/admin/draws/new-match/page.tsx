'use client';

import { useEffect, useId, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowLeft, Search, X } from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, CardDescription, CardTitle } from '@/components/ui/Card';
import { FadeIn } from '@/components/ui/FadeIn';
import { Spinner } from '@/components/ui/Spinner';

interface UserHit {
  id: string;
  email: string;
  displayName: string;
  kycStatus: string;
}

const field = 'mt-1 block w-full min-h-[44px] rounded-lg border border-white/10 bg-transparent px-3 text-text-primary';

/** Searchable single-user picker backed by the admin user search. */
function PlayerPicker({
  label,
  value,
  onChange,
  exclude,
}: {
  label: string;
  value: UserHit | null;
  onChange: (user: UserHit | null) => void;
  exclude?: string;
}) {
  const id = useId();
  const [query, setQuery] = useState('');
  const [hits, setHits] = useState<UserHit[]>([]);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const searching = query.trim().length >= 2;
  const shown = searching ? hits : [];

  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) return;
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setLoading(true);
      setFailed(false);
      try {
        const res = await fetch(`/api/admin/users?search=${encodeURIComponent(q)}&limit=8`, {
          signal: controller.signal,
        });
        if (!res.ok) throw new Error();
        const body = (await res.json()) as { data: UserHit[] };
        setHits(body.data.filter((u) => u.id !== exclude));
      } catch (error) {
        if ((error as Error).name !== 'AbortError') setFailed(true);
      } finally {
        setLoading(false);
      }
    }, 250);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [query, exclude]);

  if (value) {
    return (
      <div>
        <span className="text-sm font-semibold text-text-primary">{label}</span>
        <div className="mt-1 flex min-h-[44px] items-center justify-between gap-3 rounded-lg border border-brand-500/30 bg-brand-500/10 px-3 py-2">
          <span className="min-w-0">
            <span className="block truncate font-semibold text-text-primary">{value.displayName}</span>
            <span className="block truncate text-xs text-text-muted">{value.email}</span>
          </span>
          <button
            type="button"
            onClick={() => onChange(null)}
            className="rounded p-1 text-text-muted hover:text-text-primary"
            aria-label={`Clear ${label}`}
          >
            <X size={16} />
          </button>
        </div>
      </div>
    );
  }

  return (
    <div>
      <label htmlFor={id} className="text-sm font-semibold text-text-primary">
        {label}
      </label>
      <div className="relative">
        <Search size={16} className="pointer-events-none absolute left-3 top-1/2 mt-0.5 -translate-y-1/2 text-text-muted" aria-hidden="true" />
        <input
          id={id}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search by name or email"
          autoComplete="off"
          aria-controls={`${id}-results`}
          className={`${field} pl-9`}
        />
      </div>
      <div id={`${id}-results`} aria-live="polite" className="mt-1">
        {loading ? (
          <div className="py-2">
            <Spinner size="sm" />
          </div>
        ) : failed ? (
          <p className="text-xs text-danger-400">Search failed. Try again.</p>
        ) : searching && hits.length === 0 ? (
          <p className="text-xs text-text-muted">No players found.</p>
        ) : (
          <ul className="divide-y divide-white/5 rounded-lg border border-white/8 empty:hidden">
            {shown.map((hit) => (
              <li key={hit.id}>
                <button
                  type="button"
                  onClick={() => {
                    onChange(hit);
                    setQuery('');
                  }}
                  className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-sm hover:bg-white/5"
                >
                  <span className="min-w-0">
                    <span className="block truncate font-semibold text-text-primary">{hit.displayName}</span>
                    <span className="block truncate text-xs text-text-muted">{hit.email}</span>
                  </span>
                  <Badge variant={hit.kycStatus === 'VERIFIED' ? 'success' : 'neutral'}>
                    {hit.kycStatus === 'VERIFIED' ? 'ID verified' : hit.kycStatus.toLowerCase().replace('_', ' ')}
                  </Badge>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

export default function NewPrizeMatchPage() {
  const router = useRouter();
  const [playerA, setPlayerA] = useState<UserHit | null>(null);
  const [playerB, setPlayerB] = useState<UserHit | null>(null);
  const [gameType, setGameType] = useState('ea-sports-fc-27');
  const [prizePounds, setPrizePounds] = useState('50');
  const [games, setGames] = useState('3');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!playerA || !playerB) {
      setError('Pick both players.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const res = await fetch('/api/admin/draws/matches', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          playerAId: playerA.id,
          playerBId: playerB.id,
          gameType,
          prizePence: Math.round(Number(prizePounds) * 100),
          gamesPerMatch: Number(games),
        }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        setError(body.error || 'The match wasn’t created.');
        return;
      }
      router.push('/admin/draws');
    } catch {
      setError('Network problem. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <FadeIn>
      <div className="mx-auto max-w-2xl space-y-6">
        <Link href="/admin/draws" className="inline-flex items-center gap-1 text-sm text-text-secondary hover:text-text-primary">
          <ArrowLeft size={14} aria-hidden="true" /> Weekly draw
        </Link>
        <Card>
          <CardTitle>New prize match</CardTitle>
          <CardDescription>
            Two players you pick play for a prize PlayStake pays. Neither stakes anything. Both must pass the same checks
            as a draw entrant (21+, ID verified, Great Britain, not self-excluded, Kick connected). They&apos;re emailed
            straight away and have 7 days to play.
          </CardDescription>

          <form onSubmit={submit} className="mt-6 space-y-5">
            <PlayerPicker label="Player 1" value={playerA} onChange={setPlayerA} exclude={playerB?.id} />
            <PlayerPicker label="Player 2" value={playerB} onChange={setPlayerB} exclude={playerA?.id} />

            <label className="block text-sm font-semibold text-text-primary">
              Game
              <select value={gameType} onChange={(e) => setGameType(e.target.value)} className={field}>
                <option value="ea-sports-fc-27">EA SPORTS FC 27</option>
                <option value="tekken-8">Tekken 8</option>
              </select>
            </label>

            <div className="grid gap-4 sm:grid-cols-2">
              <label className="block text-sm font-semibold text-text-primary">
                Prize (£, whole pounds)
                <input
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={500}
                  step={1}
                  required
                  value={prizePounds}
                  onChange={(e) => setPrizePounds(e.target.value)}
                  className={field}
                />
              </label>
              <label className="block text-sm font-semibold text-text-primary">
                Games
                <input
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={9}
                  step={1}
                  required
                  value={games}
                  onChange={(e) => setGames(e.target.value)}
                  className={field}
                />
              </label>
            </div>
            <p className="text-xs text-text-muted">
              Whoever wins more of the games takes the prize. If they finish level, it&apos;s split equally.
            </p>

            {error && (
              <p role="alert" className="text-sm text-danger-400">
                {error}
              </p>
            )}
            <Button type="submit" loading={busy} disabled={!playerA || !playerB} className="w-full">
              Create prize match
            </Button>
          </form>
        </Card>
      </div>
    </FadeIn>
  );
}
