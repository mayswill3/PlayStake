import type { Metadata } from 'next';
import Link from 'next/link';
import { ControlDesk } from '@/components/tournaments/ControlDesk';
import { VenueHeader } from '@/components/tournaments/VenueHeader';
import { loadTournament, loadVenueForStaff } from '@/lib/tournaments/page';
import { getStaffPlayers } from '@/lib/tournaments/views';

export const metadata: Metadata = { title: 'Control desk' };

export default async function ControlDeskPage({ params }: { params: Promise<{ slug: string; tournament: string }> }) {
  const { slug, tournament } = await params;
  await loadVenueForStaff(slug, `/venues/${slug}/manage/${tournament}`);
  const { venue, snapshot } = await loadTournament(slug, tournament);
  return (
    <>
      <VenueHeader slug={venue.slug} name={venue.name}><Link href={`/venues/${venue.slug}/manage`}>All tournaments</Link></VenueHeader>
      <ControlDesk initial={{ snapshot, staffPlayers: await getStaffPlayers(venue, tournament) }} />
    </>
  );
}
