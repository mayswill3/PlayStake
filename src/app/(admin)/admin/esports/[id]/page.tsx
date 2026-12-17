'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { FadeIn } from '@/components/ui/FadeIn';
import { Spinner } from '@/components/ui/Spinner';
import { EsportsEventForm } from '@/components/admin/EsportsEventForm';
import type { AdminEsportsEvent } from '@/lib/esports/admin';

export default function AdminEditEsportsEventPage() {
  const { id } = useParams<{ id: string }>();
  const [event, setEvent] = useState<AdminEsportsEvent | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    fetch(`/api/admin/esports/events/${id}`)
      .then(async (response) => {
        if (response.status === 404) throw new Error('This event no longer exists.');
        if (!response.ok) throw new Error('Failed to load the event.');
        setEvent(((await response.json()) as { event: AdminEsportsEvent }).event);
      })
      .catch((loadError: Error) => setError(loadError.message));
  }, [id]);

  return (
    <FadeIn>
      <div className="mx-auto max-w-4xl space-y-6">
        <div>
          <Link href="/admin/esports" className="text-sm text-text-secondary hover:underline">
            ← Esports events
          </Link>
          <h1 className="mt-2 font-display text-2xl font-bold text-text-primary">
            {event ? event.name : 'Esports event'}
          </h1>
        </div>
        {error && <p className="text-sm text-danger-400">{error}</p>}
        {!event && !error && (
          <div className="flex justify-center py-12">
            <Spinner size="lg" />
          </div>
        )}
        {event && <EsportsEventForm key={event.id} event={event} />}
      </div>
    </FadeIn>
  );
}
