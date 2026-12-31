import type { Metadata } from 'next';
import Link from 'next/link';
import { TournamentForm } from '@/components/tournaments/TournamentForm';
import { VenueHeader } from '@/components/tournaments/VenueHeader';
import { loadVenueForStaff } from '@/lib/tournaments/page';

export const metadata: Metadata = { title: 'New tournament' };

export default async function NewTournamentPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { venue } = await loadVenueForStaff(slug, `/venues/${slug}/manage/new`);
  return (
    <>
      <VenueHeader slug={venue.slug} name={venue.name}><Link href={`/venues/${venue.slug}/manage`}>All tournaments</Link></VenueHeader>
      <main className="vt-main is-narrow" id="main-content">
        <h1 className="vt-title is-small">New tournament</h1>
        <TournamentForm venue={venue.slug} />
      </main>
    </>
  );
}
