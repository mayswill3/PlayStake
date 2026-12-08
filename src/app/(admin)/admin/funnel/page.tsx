'use client';

import { useCallback, useEffect, useState } from 'react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { FadeIn } from '@/components/ui/FadeIn';
import { Spinner } from '@/components/ui/Spinner';

type Period = '7d' | '30d' | 'all';

interface Stages {
  registered: number;
  idVerified: number;
  kickConnected: number;
  played: number;
}

interface SourceRow extends Stages {
  source: string | null;
  signups: number;
  invited: number;
  unsubscribed: number;
}

interface ReadyPlayer {
  id: string;
  displayName: string;
  username: string | null;
  kickChannel: string | null;
  isLive: boolean;
  declaredGame: string | null;
  gameInterest: string | null;
  source: string | null;
  registeredAt: string;
  kickConnectedAt: string;
}

interface FunnelResponse {
  period: Period;
  funnel: { bySource: SourceRow[]; direct: Stages };
  readyForFirstMatch: { total: number; players: ReadyPlayer[] };
  accessCandidates: number;
  bioLinks: { label: string; url: string }[];
}

const PERIODS: { value: Period; label: string }[] = [
  { value: '7d', label: 'Last 7 days' },
  { value: '30d', label: 'Last 30 days' },
  { value: 'all', label: 'All time' },
];

const BATCH_MAX = 200;

const th = 'px-4 py-3 font-mono text-[11px] uppercase tracking-widest text-text-muted';
const td = 'px-4 py-3 font-mono text-sm text-text-secondary';

function percent(part: number, whole: number): string {
  if (whole === 0) return '';
  return `${Math.round((part / whole) * 100)}%`;
}

function Count({ value, of }: { value: number; of?: number }) {
  const share = of === undefined ? '' : percent(value, of);
  return (
    <>
      {value.toLocaleString('en-GB')}
      {share && <span className="ml-1.5 text-xs text-text-muted">{share}</span>}
    </>
  );
}

function formatDate(value: string) {
  return new Date(value).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
}

function sourceLabel(source: string | null) {
  return source ?? 'No tracked link';
}

export default function AdminFunnelPage() {
  const [period, setPeriod] = useState<Period>('all');
  const [data, setData] = useState<FunnelResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // State is only set after the fetch, never synchronously in the effect;
  // the period buttons flip `loading` on themselves.
  const load = useCallback(async () => {
    try {
      const response = await fetch(`/api/admin/funnel?period=${period}`, { cache: 'no-store' });
      if (!response.ok) throw new Error();
      setData((await response.json()) as FunnelResponse);
      setError('');
    } catch {
      setError('Failed to load the funnel.');
    } finally {
      setLoading(false);
    }
  }, [period]);

  useEffect(() => {
    load();
  }, [load]);

  const rows = data?.funnel.bySource ?? [];
  const totals = rows.reduce(
    (sum, row) => ({
      signups: sum.signups + row.signups,
      invited: sum.invited + row.invited,
      registered: sum.registered + row.registered,
      idVerified: sum.idVerified + row.idVerified,
      kickConnected: sum.kickConnected + row.kickConnected,
      played: sum.played + row.played,
      unsubscribed: sum.unsubscribed + row.unsubscribed,
    }),
    { signups: 0, invited: 0, registered: 0, idVerified: 0, kickConnected: 0, played: 0, unsubscribed: 0 },
  );

  return (
    <FadeIn>
      <div className="mx-auto max-w-6xl space-y-6">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="font-display text-2xl font-bold text-text-primary">Beta Funnel</h1>
            <p className="mt-1 font-mono text-sm text-text-secondary">
              From the beta list to a first match, by the link people came from
            </p>
          </div>
          <div className="flex gap-1" role="group" aria-label="Period">
            {PERIODS.map((option) => (
              <button
                key={option.value}
                type="button"
                onClick={() => {
                  if (option.value === period) return;
                  setLoading(true);
                  setPeriod(option.value);
                }}
                aria-pressed={period === option.value}
                className={`rounded-sm px-3 py-2 font-mono text-xs transition-colors ${
                  period === option.value
                    ? 'bg-brand-400 text-ps-ink'
                    : 'bg-surface-700 text-surface-200 hover:bg-surface-600'
                }`}
              >
                {option.label}
              </button>
            ))}
          </div>
        </div>

        {error && (
          <Card>
            <p className="font-mono text-sm text-danger-400">{error}</p>
          </Card>
        )}

        {loading && !data ? (
          <div className="flex justify-center py-16">
            <Spinner size="lg" />
          </div>
        ) : data ? (
          <div className={`space-y-6 transition-opacity ${loading ? 'opacity-50' : ''}`}>
            <Card padding="none">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-white/8">
                    <tr>
                      <th className={th}>Source</th>
                      <th className={th}>Joined list</th>
                      <th className={th}>Sent account link</th>
                      <th className={th}>Registered</th>
                      <th className={th}>ID verified</th>
                      <th className={th}>Kick connected</th>
                      <th className={th}>Played a match</th>
                      <th className={th}>Unsubscribed</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/8">
                    {rows.length === 0 && (
                      <tr>
                        <td className={td} colSpan={8}>
                          No beta sign-ups in this period.
                        </td>
                      </tr>
                    )}
                    {rows.map((row) => (
                      <tr key={row.source ?? 'none'}>
                        <td className={`${td} text-surface-200`}>{sourceLabel(row.source)}</td>
                        <td className={td}><Count value={row.signups} /></td>
                        <td className={td}><Count value={row.invited} of={row.signups} /></td>
                        <td className={td}><Count value={row.registered} of={row.signups} /></td>
                        <td className={td}><Count value={row.idVerified} of={row.signups} /></td>
                        <td className={td}><Count value={row.kickConnected} of={row.signups} /></td>
                        <td className={td}><Count value={row.played} of={row.signups} /></td>
                        <td className={td}><Count value={row.unsubscribed} /></td>
                      </tr>
                    ))}
                    {rows.length > 1 && (
                      <tr className="font-semibold">
                        <td className={`${td} text-surface-100`}>All sources</td>
                        <td className={td}><Count value={totals.signups} /></td>
                        <td className={td}><Count value={totals.invited} of={totals.signups} /></td>
                        <td className={td}><Count value={totals.registered} of={totals.signups} /></td>
                        <td className={td}><Count value={totals.idVerified} of={totals.signups} /></td>
                        <td className={td}><Count value={totals.kickConnected} of={totals.signups} /></td>
                        <td className={td}><Count value={totals.played} of={totals.signups} /></td>
                        <td className={td}><Count value={totals.unsubscribed} /></td>
                      </tr>
                    )}
                    <tr>
                      <td className={`${td} text-surface-200`}>Registered without the list</td>
                      <td className={td}>—</td>
                      <td className={td}>—</td>
                      <td className={td}><Count value={data.funnel.direct.registered} /></td>
                      <td className={td}><Count value={data.funnel.direct.idVerified} of={data.funnel.direct.registered} /></td>
                      <td className={td}><Count value={data.funnel.direct.kickConnected} of={data.funnel.direct.registered} /></td>
                      <td className={td}><Count value={data.funnel.direct.played} of={data.funnel.direct.registered} /></td>
                      <td className={td}>—</td>
                    </tr>
                  </tbody>
                </table>
              </div>
              <p className="border-t border-white/8 px-4 py-3 font-mono text-xs text-text-muted">
                Percentages are of people who joined the list (or, for the last row, who registered). Sign-ups and
                accounts are matched by email address. A match counts once it has been accepted, not if it was
                cancelled first.
              </p>
            </Card>

            <div className="grid gap-6 lg:grid-cols-2">
              <BetaAccessCard candidates={data.accessCandidates} onSent={load} />
              <BioLinksCard links={data.bioLinks} />
            </div>

            <ReadyCard total={data.readyForFirstMatch.total} players={data.readyForFirstMatch.players} />
          </div>
        ) : null}
      </div>
    </FadeIn>
  );
}

function BetaAccessCard({ candidates, onSent }: { candidates: number; onSent: () => void }) {
  const [count, setCount] = useState(50);
  const [confirming, setConfirming] = useState(false);
  const [sending, setSending] = useState(false);
  const [message, setMessage] = useState('');
  const batch = Math.max(1, Math.min(count, candidates, BATCH_MAX));

  async function send() {
    setSending(true);
    setMessage('');
    try {
      const response = await fetch('/api/admin/funnel/beta-access', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ limit: batch }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) {
        setMessage(body.error || 'Could not send. Please try again.');
        return;
      }
      setMessage(`Queued ${body.sent} ${body.sent === 1 ? 'email' : 'emails'}. ${body.remaining} left to send.`);
      onSent();
    } catch {
      setMessage('Could not send. Please try again.');
    } finally {
      setSending(false);
      setConfirming(false);
    }
  }

  return (
    <Card>
      <h2 className="font-display text-lg font-bold text-text-primary">Email the beta list</h2>
      <p className="mt-1 text-sm text-text-secondary">
        {candidates === 0
          ? 'Everyone on the list who plays or streams has been sent a link to create an account.'
          : `${candidates.toLocaleString('en-GB')} ${candidates === 1 ? 'person' : 'people'} on the list (players and streamers, with no account yet) haven't been sent a link to create an account. They were told we'd email them when the beta opened.`}
      </p>
      {candidates > 0 && (
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <label className="flex items-center gap-2 font-mono text-sm text-text-secondary">
            Next
            <input
              type="number"
              min={1}
              max={Math.min(candidates, BATCH_MAX)}
              value={count}
              onChange={(event) => {
                setCount(Number(event.target.value) || 1);
                setConfirming(false);
              }}
              className="h-10 w-20 rounded-sm border border-white/10 bg-surface-800 px-2 text-surface-100"
            />
            oldest sign-ups
          </label>
          {confirming ? (
            <>
              <Button variant="primary" size="sm" loading={sending} onClick={send}>
                Send {batch} {batch === 1 ? 'email' : 'emails'}
              </Button>
              <Button variant="ghost" size="sm" onClick={() => setConfirming(false)} disabled={sending}>
                Cancel
              </Button>
            </>
          ) : (
            <Button variant="secondary" size="sm" onClick={() => setConfirming(true)}>
              Email {batch}
            </Button>
          )}
        </div>
      )}
      <p className="mt-3 font-mono text-xs text-text-muted">
        Each person gets it once, with an unsubscribe link. Anyone who has an account or has unsubscribed is skipped.
        New sign-ups get the link in their confirmation, so they never need this.
      </p>
      {message && (
        <p className="mt-3 font-mono text-sm text-surface-200" role="status">
          {message}
        </p>
      )}
    </Card>
  );
}

function BioLinksCard({ links }: { links: { label: string; url: string }[] }) {
  const [copied, setCopied] = useState('');

  async function copy(url: string) {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(url);
    } catch {
      setCopied('');
    }
  }

  return (
    <Card>
      <h2 className="font-display text-lg font-bold text-text-primary">Bio links</h2>
      <p className="mt-1 text-sm text-text-secondary">
        Use these in each profile&apos;s bio, so sign-ups show up under the right source above.
      </p>
      <ul className="mt-4 space-y-3">
        {links.map((link) => (
          <li key={link.url}>
            <p className="font-mono text-xs uppercase tracking-widest text-text-muted">{link.label}</p>
            <div className="mt-1 flex items-center gap-2">
              <code className="min-w-0 flex-1 truncate rounded-sm bg-surface-800 px-2 py-1.5 font-mono text-xs text-surface-200">
                {link.url}
              </code>
              <Button variant="ghost" size="sm" onClick={() => copy(link.url)}>
                {copied === link.url ? 'Copied' : 'Copy'}
              </Button>
            </div>
          </li>
        ))}
      </ul>
    </Card>
  );
}

function ReadyCard({ total, players }: { total: number; players: ReadyPlayer[] }) {
  return (
    <Card padding="none">
      <div className="px-4 pt-4">
        <h2 className="font-display text-lg font-bold text-text-primary">
          Ready for a first match ({total.toLocaleString('en-GB')})
        </h2>
        <p className="mt-1 text-sm text-text-secondary">
          ID verified and Kick connected, but no match yet. Pair each with a friendly streamer and a referee, longest
          waiting first.
          {total > players.length && ` Showing the ${players.length} who have waited longest.`}
        </p>
      </div>
      {players.length === 0 ? (
        <p className="px-4 py-4 font-mono text-sm text-text-muted">Nobody is waiting.</p>
      ) : (
        <div className="mt-3 overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-y border-white/8">
              <tr>
                <th className={th}>Player</th>
                <th className={th}>Kick channel</th>
                <th className={th}>Game</th>
                <th className={th}>Source</th>
                <th className={th}>Kick connected</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/8">
              {players.map((player) => (
                <tr key={player.id}>
                  <td className="px-4 py-3">
                    <p className="font-mono font-medium text-surface-200">{player.displayName}</p>
                    {player.username && <p className="font-mono text-xs text-text-muted">@{player.username}</p>}
                  </td>
                  <td className={td}>
                    {player.kickChannel ? (
                      <a
                        href={`https://kick.com/${encodeURIComponent(player.kickChannel)}`}
                        target="_blank"
                        rel="noreferrer"
                        className="transition-colors hover:text-brand-400"
                      >
                        {player.kickChannel}
                      </a>
                    ) : (
                      '—'
                    )}
                    {player.isLive && (
                      <span className="ml-2">
                        <Badge variant="success">Live</Badge>
                      </span>
                    )}
                  </td>
                  <td className={td}>{player.declaredGame ?? player.gameInterest ?? '—'}</td>
                  <td className={td}>{player.source ?? '—'}</td>
                  <td className={td}>{formatDate(player.kickConnectedAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}
