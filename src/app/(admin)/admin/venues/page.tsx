'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, CardDescription, CardTitle } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { Spinner } from '@/components/ui/Spinner';
import { send } from '@/components/tournaments/useTournament';

interface Venue {
  id: string;
  slug: string;
  name: string;
  address: string | null;
  published: boolean;
  staff: { user: { id: string; displayName: string; email: string } }[];
  _count: { tournaments: number };
}

export default function AdminVenuesPage() {
  const [venues, setVenues] = useState<Venue[] | null>(null);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/admin/venues', { cache: 'no-store' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      setVenues(data.venues);
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message : "Couldn't load venues");
    }
  }, []);
  useEffect(() => void load(), [load]);

  const change = async (method: string, id: string, body: unknown) => {
    setError('');
    const res = await send(method, `/api/admin/venues/${id}`, body);
    if (!res.ok) setError(res.error);
    else await load();
    return res.ok;
  };

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold">Venues</h1>
        <p className="mt-1 text-sm text-text-secondary">Bars and clubs that run their own tournaments on PlayStake, and who can run them.</p>
      </div>
      {error && <p role="alert" className="rounded-lg border border-danger-500/25 bg-danger-500/10 p-3 text-sm text-danger-500">{error}</p>}
      {!venues && !error && <Spinner />}
      {venues?.map((venue) => <VenueCard key={venue.id} venue={venue} change={change} />)}
    </div>
  );
}

function VenueCard({ venue, change }: { venue: Venue; change: (method: string, id: string, body: unknown) => Promise<boolean> }) {
  const [email, setEmail] = useState('');
  return (
    <Card>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <CardTitle>{venue.name}</CardTitle>
          <CardDescription>{venue.address}</CardDescription>
        </div>
        <Badge variant={venue.published ? 'success' : 'neutral'}>{venue.published ? 'Public' : 'Hidden'}</Badge>
      </div>
      <p className="mt-3 text-sm text-text-secondary">
        {venue.published ? 'Anyone can see its tournaments and sign up.' : 'Only its staff and PlayStake admins can see its pages.'} Tournaments so far: {venue._count.tournaments}.
      </p>
      <div className="mt-4 flex flex-wrap items-center gap-4">
        <Button variant={venue.published ? 'secondary' : 'primary'} onClick={() => change('PATCH', venue.id, { published: !venue.published })}>
          {venue.published ? 'Hide from the public' : 'Make public'}
        </Button>
        <Link className="text-sm font-semibold underline underline-offset-4" href={`/venues/${venue.slug}/manage`}>Run tournaments</Link>
        <Link className="text-sm font-semibold underline underline-offset-4" href={`/venues/${venue.slug}`}>View its page</Link>
      </div>
      <h2 className="mt-6 text-sm font-bold">Staff</h2>
      <p className="text-sm text-text-secondary">They need a PlayStake account with a verified email. This only lets them run this venue&apos;s tournaments.</p>
      <ul className="mt-2 divide-y divide-white/8">
        {venue.staff.map(({ user }) => (
          <li key={user.id} className="flex items-center justify-between gap-3 py-2 text-sm">
            <span className="min-w-0 break-words">{user.displayName}, {user.email}</span>
            <Button variant="ghost" size="sm" onClick={() => change('DELETE', venue.id, { email: user.email })}>Remove</Button>
          </li>
        ))}
      </ul>
      <form
        className="mt-3 flex items-end gap-3"
        onSubmit={async (event) => {
          event.preventDefault();
          if (await change('POST', venue.id, { email })) setEmail('');
        }}
      >
        <div className="flex-1"><Input label="Add staff by email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} /></div>
        <Button type="submit">Add</Button>
      </form>
    </Card>
  );
}
