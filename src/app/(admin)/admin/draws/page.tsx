'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { AlertTriangle, CheckCircle2, Gift, Play, ShieldCheck } from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, CardDescription, CardTitle } from '@/components/ui/Card';
import { Dialog } from '@/components/ui/Dialog';
import { EmptyState } from '@/components/ui/EmptyState';
import { FadeIn } from '@/components/ui/FadeIn';
import { Spinner } from '@/components/ui/Spinner';
import { formatCents } from '@/lib/utils/format';
import { formatLondonDateTime, formatLondonDay } from '@/lib/draws/london-time';
import type { getDrawAdminDashboard } from '@/lib/draws/admin';

type Dashboard = Awaited<ReturnType<typeof getDrawAdminDashboard>>;
type AdminMatch = Dashboard['active'][number];

const when = (iso: string | null) => (iso ? formatLondonDateTime(new Date(iso)) : '—');
const CHOICE: Record<string, string> = { EA_SPORTS_FC_27: 'FC 27', TEKKEN_8: 'Tekken 8', EITHER: 'Either' };
const th = 'px-3 py-2.5 font-mono text-[11px] uppercase tracking-widest text-text-muted';
const td = 'px-3 py-2.5 align-top';

function matchStatus(match: AdminMatch) {
  const variant =
    match.status === 'PLAYED' ? 'success' : match.status === 'STARTED' ? 'info' : match.status === 'SCHEDULED' || match.status === 'PENDING_START' ? 'warning' : 'neutral';
  const outcome =
    match.status === 'PLAYED'
      ? match.outcome === 'PLAYER_A_WIN'
        ? `: ${match.playerA.displayName} won`
        : match.outcome === 'PLAYER_B_WIN'
          ? `: ${match.playerB.displayName} won`
          : match.outcome === 'DRAW'
            ? ': level'
            : ''
      : '';
  return (
    <Badge variant={variant}>
      {match.status.replace('_', ' ').toLowerCase()}
      {outcome}
    </Badge>
  );
}

function MatchesTable({ matches, onAction }: { matches: AdminMatch[]; onAction?: (m: AdminMatch, action: 'extend' | 'cancel') => void }) {
  if (matches.length === 0) return <p className="px-4 py-6 text-sm text-text-secondary">No matches.</p>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[720px] text-left text-sm">
        <thead className="border-b border-white/8">
          <tr>
            {['Players', 'Game', 'Prize', 'Play by', 'Status', 'Referee', ''].map((h) => (
              <th key={h} className={th}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {matches.map((match) => {
            const changeable = ['SCHEDULED', 'PENDING_START', 'LAPSED'].includes(match.status);
            return (
              <tr key={match.id} className="border-b border-white/5 last:border-0">
                <td className={td}>
                  <span className="font-semibold text-text-primary">{match.playerA.displayName}</span>
                  <span className="text-text-muted"> vs </span>
                  <span className="font-semibold text-text-primary">{match.playerB.displayName}</span>
                  <span className="block text-xs text-text-muted">
                    {match.source === 'ADMIN' ? 'Picked by admin' : `Draw #${match.position}`}
                  </span>
                </td>
                <td className={`${td} text-text-secondary`}>
                  {match.game}, {match.gamesPerMatch} games
                </td>
                <td className={`${td} text-text-secondary`}>{formatCents(match.prizePence)}</td>
                <td className={`${td} text-text-secondary`}>{when(match.playBy)}</td>
                <td className={td}>{matchStatus(match)}</td>
                <td className={`${td} text-text-secondary`}>
                  {match.referee ? (
                    <>
                      {match.referee.status.toLowerCase().replace('_', ' ')}
                      {match.referee.name ? ` (${match.referee.name})` : ''}
                    </>
                  ) : (
                    '—'
                  )}
                  {match.betId && (
                    <Link href={`/admin/matches/${match.betId}`} className="block text-xs font-semibold text-brand-400 hover:underline">
                      View match
                    </Link>
                  )}
                </td>
                <td className={`${td} whitespace-nowrap text-right`}>
                  {onAction && changeable && (
                    <span className="inline-flex gap-2">
                      <button type="button" onClick={() => onAction(match, 'extend')} className="text-xs font-semibold text-brand-400 hover:underline">
                        Extend
                      </button>
                      {match.status !== 'LAPSED' && (
                        <button type="button" onClick={() => onAction(match, 'cancel')} className="text-xs font-semibold text-danger-400 hover:underline">
                          Cancel
                        </button>
                      )}
                    </span>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export default function AdminDrawsPage() {
  const [data, setData] = useState<Dashboard | null>(null);
  const [loadError, setLoadError] = useState('');
  const [runOpen, setRunOpen] = useState(false);
  const [confirmText, setConfirmText] = useState('');
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState('');
  const [notice, setNotice] = useState('');
  const [pending, setPending] = useState<{ match: AdminMatch; action: 'extend' | 'cancel' } | null>(null);
  const [extendDays, setExtendDays] = useState(7);

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/admin/draws', { cache: 'no-store' });
      if (!res.ok) throw new Error();
      setData((await res.json()) as Dashboard);
      setLoadError('');
    } catch {
      setLoadError('Failed to load the weekly draw.');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function post(url: string, method: 'POST' | 'PATCH', body?: unknown) {
    setBusy(true);
    setActionError('');
    try {
      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setActionError(json.error || 'That didn’t work.');
        return null;
      }
      await load();
      return json;
    } catch {
      setActionError('Network problem. Please try again.');
      return null;
    } finally {
      setBusy(false);
    }
  }

  async function runDrawNow() {
    if (!data) return;
    const json = await post(`/api/admin/draws/${data.current.id}/run`, 'POST', { confirm: confirmText });
    if (json) {
      const r = json.result;
      setNotice(
        r.outcome === 'cancelled'
          ? `Draw cancelled (fewer than two eligible entries). ${r.carriedOver} carried to next week.`
          : `Draw run: ${r.matches} match${r.matches === 1 ? '' : 'es'}, ${r.carriedOver} carried over, ${r.excluded} excluded, ${r.notDrawn} not drawn.`,
      );
      setRunOpen(false);
      setConfirmText('');
    }
  }

  async function confirmMatchAction() {
    if (!pending) return;
    const body = pending.action === 'extend' ? { action: 'extend', days: extendDays } : { action: 'cancel' };
    const json = await post(`/api/admin/draws/matches/${pending.match.id}`, 'PATCH', body);
    if (json) {
      setNotice(pending.action === 'extend' ? 'Deadline extended.' : 'Match cancelled.');
      setPending(null);
    }
  }

  if (!data) {
    return (
      <FadeIn>
        <div className="mx-auto max-w-6xl py-12 text-center">
          {loadError ? <p className="text-sm text-danger-400">{loadError}</p> : <Spinner size="lg" />}
        </div>
      </FadeIn>
    );
  }

  const { current, staffReferee } = data;
  const isOpen = current.status === 'OPEN';

  return (
    <FadeIn>
      <div className="mx-auto max-w-6xl space-y-6">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="font-display text-2xl font-bold text-text-primary">Weekly draw</h1>
            <p className="mt-1 text-sm text-text-secondary">
              Free entry, drawn every Sunday at 20:00 UK time. PlayStake funds every prize. Public page:{' '}
              <Link href="/weekly-draw" target="_blank" className="font-semibold text-brand-400 hover:underline">
                /weekly-draw
              </Link>
            </p>
          </div>
          <Link
            href="/admin/draws/new-match"
            className="inline-flex min-h-[44px] items-center rounded-lg bg-brand-400 px-4 text-sm font-semibold text-ps-ink hover:bg-brand-500"
          >
            New prize match
          </Link>
        </div>

        {notice && (
          <p role="status" className="flex items-center gap-2 rounded-lg border border-brand-500/25 bg-brand-500/10 p-3 text-sm text-text-primary">
            <CheckCircle2 size={16} className="text-brand-400" aria-hidden="true" /> {notice}
          </p>
        )}
        {actionError && !runOpen && !pending && (
          <p role="alert" className="rounded-lg border border-danger-500/25 bg-danger-500/10 p-3 text-sm text-danger-400">
            {actionError}
          </p>
        )}

        {/* Staff referee every prize match. */}
        <Card>
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="flex items-start gap-3">
              <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-brand-400" aria-hidden="true" />
              <div>
                <CardTitle>Refereeing prize matches</CardTitle>
                <CardDescription>
                  Admins referee every prize match, with no referee fee. When one starts, every admin is emailed and it
                  appears in the Referee Hub for {data.config.refereeClaimWindowMinutes} minutes. You must be live on
                  Kick to start refereeing it.
                </CardDescription>
                {data.awaitingReferee > 0 && (
                  <p className="mt-2 flex items-center gap-1.5 text-sm font-semibold text-warning-400">
                    <AlertTriangle size={14} aria-hidden="true" />
                    {data.awaitingReferee} prize match{data.awaitingReferee === 1 ? ' is' : 'es are'} waiting for a referee now
                  </p>
                )}
              </div>
            </div>
            {staffReferee.status === null ? (
              <Button onClick={() => void post('/api/admin/draws/referee-profile', 'POST')} loading={busy}>
                Set up refereeing
              </Button>
            ) : staffReferee.status !== 'APPROVED' ? (
              <Badge variant="warning">Your referee profile is {staffReferee.status.toLowerCase()}</Badge>
            ) : !staffReferee.codeAccepted ? (
              <Link href="/referee" className="text-sm font-semibold text-brand-400 hover:underline">
                Accept the Referee Code in the Referee Hub
              </Link>
            ) : (
              <Link href="/referee" className="text-sm font-semibold text-brand-400 hover:underline">
                Open the Referee Hub
              </Link>
            )}
          </div>
        </Card>

        {/* This week */}
        <Card>
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <CardTitle>Week of {formatLondonDay(new Date(current.weekStart))}</CardTitle>
              <CardDescription>
                {isOpen ? `Entries close ${when(current.closesAt)}.` : `Status: ${current.status.toLowerCase()}.`}
              </CardDescription>
            </div>
            {isOpen && (
              <Button variant="primary" onClick={() => { setActionError(''); setRunOpen(true); }}>
                <Play size={14} className="mr-1.5" aria-hidden="true" /> Run draw now
              </Button>
            )}
          </div>
          <dl className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
            {[
              ['Entries', String(current.entryCount)],
              ['Prize per match', `${formatCents(current.prizePence)} · ${current.gamesPerMatch} games`],
              ['Likely cost', formatCents(current.cost.likelyPence)],
              ['Maximum cost', `${formatCents(current.cost.maxPence)} (${current.maxMatches} matches)`],
            ].map(([label, value]) => (
              <div key={label} className="rounded-lg border border-white/8 p-3">
                <dt className="font-mono text-[11px] uppercase tracking-widest text-text-muted">{label}</dt>
                <dd className="mt-1 font-semibold text-text-primary">{value}</dd>
              </div>
            ))}
          </dl>
          <p className="mt-2 text-xs text-text-muted">
            Likely cost assumes every eligible entrant is paired. Next week has {data.next.entryCount}{' '}
            {data.next.entryCount === 1 ? 'entry' : 'entries'} so far (carried over).
          </p>

          <h3 className="mt-6 text-sm font-semibold text-text-primary">Entrants</h3>
          {current.entries.length === 0 ? (
            <EmptyState icon={<Gift size={28} />} title="No entries yet" description="Entries appear here as players enter." />
          ) : (
            <div className="mt-2 overflow-x-auto">
              <table className="w-full min-w-[640px] text-left text-sm">
                <thead className="border-b border-white/8">
                  <tr>
                    {['Player', 'Game', 'Entered', 'Notes'].map((h) => (
                      <th key={h} className={th}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {current.entries.map((entry) => (
                    <tr key={entry.id} className="border-b border-white/5 last:border-0">
                      <td className={td}>
                        <Link href={`/admin/users/${entry.user.id}`} className="font-semibold text-text-primary hover:underline">
                          {entry.user.displayName}
                        </Link>
                        <span className="block text-xs text-text-muted">{entry.user.email}</span>
                      </td>
                      <td className={`${td} text-text-secondary`}>{CHOICE[entry.gameChoice] ?? entry.gameChoice}</td>
                      <td className={`${td} text-text-secondary`}>{when(entry.createdAt)}</td>
                      <td className={td}>
                        <span className="flex flex-wrap gap-1">
                          {entry.guaranteed && <Badge variant="info">Guaranteed</Badge>}
                          {!entry.qualified && <Badge variant="neutral">Not qualified</Badge>}
                          {entry.ineligibleReason && <Badge variant="danger">{entry.ineligibleReason}</Badge>}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        <Card padding="none">
          <div className="p-4">
            <CardTitle>Matches to play</CardTitle>
            <CardDescription>Drawn and admin-picked matches that haven&apos;t finished.</CardDescription>
          </div>
          <MatchesTable matches={data.active} onAction={(match, action) => { setActionError(''); setPending({ match, action }); }} />
        </Card>

        <Card>
          <CardTitle>History</CardTitle>
          <CardDescription>
            Each draw stores its random seed, the entrant order and the shuffled order. &quot;Shuffle verified&quot; means the
            shuffle was re-run from the seed and matched.
          </CardDescription>
          {data.history.length === 0 ? (
            <p className="mt-4 text-sm text-text-secondary">No draws have run yet.</p>
          ) : (
            <div className="mt-4 space-y-2">
              {data.history.map((draw) => (
                <details key={draw.id} className="rounded-lg border border-white/8">
                  <summary className="flex cursor-pointer flex-wrap items-center gap-2 px-4 py-3 text-sm">
                    <span className="font-semibold text-text-primary">Week of {formatLondonDay(new Date(draw.weekStart))}</span>
                    <Badge variant={draw.status === 'DRAWN' ? 'success' : 'neutral'}>{draw.status.toLowerCase()}</Badge>
                    <span className="text-text-secondary">
                      {draw.entryCount} entries · {draw.matches.length} matches · run by {draw.runBy ?? '—'} {when(draw.drawnAt)}
                    </span>
                    <Badge variant={draw.shuffleVerified ? 'success' : 'danger'}>
                      {draw.shuffleVerified ? 'Shuffle verified' : 'Shuffle mismatch'}
                    </Badge>
                  </summary>
                  <div className="space-y-3 border-t border-white/8 px-4 py-3 text-xs text-text-secondary">
                    <p>
                      Seed: <code className="break-all font-mono text-text-primary">{draw.randomSeed}</code>
                    </p>
                    <p>
                      Entrant order (entry ids, by entry time):{' '}
                      <code className="break-all font-mono">{JSON.stringify(draw.entrantOrder)}</code>
                    </p>
                    <p>
                      Shuffled order: <code className="break-all font-mono">{JSON.stringify(draw.shuffledOrder)}</code>
                    </p>
                    <details>
                      <summary className="cursor-pointer font-semibold">Full draw log</summary>
                      <pre className="mt-2 max-h-80 overflow-auto rounded bg-black/30 p-3 font-mono text-[11px]">
                        {JSON.stringify(draw.drawLog, null, 2)}
                      </pre>
                    </details>
                    <MatchesTable matches={draw.matches} onAction={(match, action) => { setActionError(''); setPending({ match, action }); }} />
                  </div>
                </details>
              ))}
            </div>
          )}
        </Card>

        {data.recentAdminMatches.length > 0 && (
          <Card padding="none">
            <div className="p-4">
              <CardTitle>Finished admin prize matches</CardTitle>
            </div>
            <MatchesTable matches={data.recentAdminMatches} onAction={(match, action) => { setActionError(''); setPending({ match, action }); }} />
          </Card>
        )}
      </div>

      <Dialog
        open={runOpen}
        onClose={() => { setRunOpen(false); setConfirmText(''); }}
        title="Run this week's draw now?"
        actions={
          <>
            <Button variant="ghost" onClick={() => { setRunOpen(false); setConfirmText(''); }}>
              Keep it open
            </Button>
            <Button variant="danger" loading={busy} disabled={confirmText !== 'RUN'} onClick={() => void runDrawNow()}>
              Run the draw
            </Button>
          </>
        }
      >
        <div className="space-y-3 text-sm text-text-secondary">
          <p>
            This closes entries straight away (it&apos;s due {when(current.closesAt)}), shuffles the {current.entryCount}{' '}
            {current.entryCount === 1 ? 'entry' : 'entries'} and creates up to {current.maxMatches} matches. It can&apos;t be
            undone, and it&apos;s recorded in the audit log.
          </p>
          <label className="block">
            <span className="font-semibold text-text-primary">Type RUN to confirm</span>
            <input
              value={confirmText}
              onChange={(e) => setConfirmText(e.target.value)}
              autoComplete="off"
              className="mt-1 block w-full rounded-lg border border-white/10 bg-transparent px-3 py-2 text-text-primary"
            />
          </label>
          {actionError && <p role="alert" className="text-danger-400">{actionError}</p>}
        </div>
      </Dialog>

      <Dialog
        open={pending !== null}
        onClose={() => setPending(null)}
        title={pending?.action === 'extend' ? 'Extend the deadline' : 'Cancel this match?'}
        actions={
          <>
            <Button variant="ghost" onClick={() => setPending(null)}>
              Back
            </Button>
            <Button variant={pending?.action === 'cancel' ? 'danger' : 'primary'} loading={busy} onClick={() => void confirmMatchAction()}>
              {pending?.action === 'extend' ? 'Extend' : 'Cancel match'}
            </Button>
          </>
        }
      >
        {pending && (
          <div className="space-y-3 text-sm text-text-secondary">
            <p>
              {pending.match.playerA.displayName} vs {pending.match.playerB.displayName}, play by {when(pending.match.playBy)}.
            </p>
            {pending.action === 'extend' ? (
              <label className="block">
                <span className="font-semibold text-text-primary">Extra days</span>
                <select
                  value={extendDays}
                  onChange={(e) => setExtendDays(Number(e.target.value))}
                  className="mt-1 block w-full rounded-lg border border-white/10 bg-transparent px-3 py-2 text-text-primary"
                >
                  {[1, 2, 3, 7, 14].map((d) => (
                    <option key={d} value={d}>
                      {d} day{d === 1 ? '' : 's'}
                    </option>
                  ))}
                </select>
                {pending.match.status === 'LAPSED' && (
                  <span className="mt-1 block text-xs">The match lapsed; extending reopens it from today.</span>
                )}
              </label>
            ) : (
              <p>The players won&apos;t be able to start it. Nobody is paid. This is recorded in the audit log.</p>
            )}
            {actionError && <p role="alert" className="text-danger-400">{actionError}</p>}
          </div>
        )}
      </Dialog>
    </FadeIn>
  );
}
