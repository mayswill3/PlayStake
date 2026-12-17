'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Trophy } from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { Card } from '@/components/ui/Card';
import { EmptyState } from '@/components/ui/EmptyState';
import { FadeIn } from '@/components/ui/FadeIn';
import { Spinner } from '@/components/ui/Spinner';
import { ESPORTS_GAMES } from '@/lib/esports/games';
import type { AdminEsportsEvent } from '@/lib/esports/admin';

interface ListResponse {
  games: Array<{ slug: string; name: string }>;
  events: AdminEsportsEvent[];
}

function formatDay(value: string) {
  return new Date(`${value}T00:00:00Z`).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

export default function AdminEsportsPage() {
  const [data, setData] = useState<ListResponse | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    fetch('/api/admin/esports/events')
      .then(async (response) => {
        if (!response.ok) throw new Error();
        setData((await response.json()) as ListResponse);
      })
      .catch(() => setError('Failed to load esports events.'));
  }, []);

  const missingGames = data
    ? ESPORTS_GAMES.filter((game) => !data.games.some((row) => row.slug === game.slug))
    : [];

  return (
    <FadeIn>
      <div className="mx-auto max-w-6xl space-y-6">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="font-display text-2xl font-bold text-text-primary">Esports events</h1>
            <p className="mt-1 text-sm text-text-secondary">
              Tournament results for the public{' '}
              <Link href="/esports" target="_blank" className="font-semibold text-brand-400 hover:underline">
                /esports
              </Link>{' '}
              pages, entered by hand from published sources.
            </p>
          </div>
          <Link
            href="/admin/esports/new"
            className="inline-flex min-h-[44px] items-center rounded-lg bg-brand-400 px-4 text-sm font-semibold text-ps-ink hover:bg-brand-500"
          >
            New event
          </Link>
        </div>

        {missingGames.length > 0 && (
          <p role="alert" className="rounded-lg border border-amber-400/30 bg-amber-400/10 p-4 text-sm text-text-secondary">
            {missingGames.map((game) => game.name).join(' and ')} {missingGames.length === 1 ? "isn't" : "aren't"} set
            up in this database yet, so events for {missingGames.length === 1 ? 'it' : 'them'} can&apos;t be saved.
            Run <code>npm run db:seed:esports</code> once.
          </p>
        )}

        {error && <p className="text-sm text-danger-400">{error}</p>}

        {!data && !error ? (
          <div className="flex justify-center py-12">
            <Spinner size="lg" />
          </div>
        ) : data && data.events.length === 0 ? (
          <EmptyState icon={<Trophy size={32} />} title="No events yet" description="Create the first event to start the esports pages." />
        ) : data ? (
          <Card padding="none" className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-white/8">
                <tr>
                  {['Event', 'Game', 'Dates', 'Status', 'Visibility', ''].map((header) => (
                    <th key={header} className="px-4 py-3 font-mono text-[11px] uppercase tracking-widest text-text-muted">
                      {header}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {data.events.map((event) => (
                  <tr key={event.id} className="border-b border-white/5 last:border-0">
                    <td className="px-4 py-3 font-semibold text-text-primary">{event.name}</td>
                    <td className="px-4 py-3 text-text-secondary">{event.gameName}</td>
                    <td className="px-4 py-3 text-text-secondary">
                      {formatDay(event.startDate)}
                      {event.endDate && event.endDate !== event.startDate ? ` – ${formatDay(event.endDate)}` : ''}
                    </td>
                    <td className="px-4 py-3">
                      <Badge variant={event.status === 'COMPLETED' ? 'info' : 'warning'}>
                        {event.status === 'COMPLETED' ? 'Completed' : 'Upcoming'}
                      </Badge>
                    </td>
                    <td className="px-4 py-3">
                      <Badge variant={event.published ? 'success' : 'neutral'}>
                        {event.published ? 'Published' : 'Draft'}
                      </Badge>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <Link href={`/admin/esports/${event.id}`} className="font-semibold text-brand-400 hover:underline">
                        Edit
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        ) : null}
      </div>
    </FadeIn>
  );
}
