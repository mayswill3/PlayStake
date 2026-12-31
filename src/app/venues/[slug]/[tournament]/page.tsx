import type { Metadata } from 'next';
import Link from 'next/link';
import { TournamentPage } from '@/components/tournaments/TournamentPage';
import { VenueFooter, VenueHeader } from '@/components/tournaments/VenueHeader';
import { loadTournament } from '@/lib/tournaments/page';

type Props = { params: Promise<{ slug: string; tournament: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug, tournament } = await params;
  const { snapshot, venue } = await loadTournament(slug, tournament);
  return { title: `${snapshot.tournament.title} at ${venue.name}` };
}

export default async function Page({ params }: Props) {
  const { slug, tournament } = await params;
  const { venue, user, staff, snapshot } = await loadTournament(slug, tournament);
  return (
    <>
      <VenueHeader slug={venue.slug} name={venue.name}>
        {staff && <Link href={`/venues/${venue.slug}/manage/${tournament}`}>Control desk</Link>}
      </VenueHeader>
      <TournamentPage initial={snapshot} account={user?.displayName ?? null} />
      <VenueFooter address={venue.address} />
    </>
  );
}
