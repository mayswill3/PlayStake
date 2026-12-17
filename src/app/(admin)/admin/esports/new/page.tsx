'use client';

import Link from 'next/link';
import { FadeIn } from '@/components/ui/FadeIn';
import { EsportsEventForm } from '@/components/admin/EsportsEventForm';

export default function AdminNewEsportsEventPage() {
  return (
    <FadeIn>
      <div className="mx-auto max-w-4xl space-y-6">
        <div>
          <Link href="/admin/esports" className="text-sm text-text-secondary hover:underline">
            ← Esports events
          </Link>
          <h1 className="mt-2 font-display text-2xl font-bold text-text-primary">New esports event</h1>
          <p className="mt-1 text-sm text-text-secondary">Saved as a draft unless you tick Published.</p>
        </div>
        <EsportsEventForm />
      </div>
    </FadeIn>
  );
}
