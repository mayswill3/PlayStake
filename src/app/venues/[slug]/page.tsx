import type { Metadata } from 'next';
import Link from 'next/link';
import { VenueFooter, VenueHeader } from '@/components/tournaments/VenueHeader';
import { formatLondonDateTime } from '@/lib/draws/london-time';
import { loadVenue } from '@/lib/tournaments/page';
import { listTournaments, type TournamentListItem } from '@/lib/tournaments/views';

type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { venue } = await loadVenue((await params).slug);
  return { title: `Tournaments at ${venue.name}` };
}

export default async function VenuePage({ params }: Props) {
  const { venue, staff } = await loadVenue((await params).slug);
  const all = await listTournaments(venue.id);
  const live = all.filter((t) => t.status === 'LIVE');
  const open = all.filter((t) => t.status === 'OPEN').reverse();
  const past = all.filter((t) => t.status === 'COMPLETED').slice(0, 8);

  return (
    <>
      <VenueHeader slug={venue.slug} name={venue.name}>
        {staff && <Link href={`/venues/${venue.slug}/manage`}>Run tournaments</Link>}
      </VenueHeader>
      <main className="vt-main" id="main-content">
        <div className="vt-hero">
          <h1 className="vt-title">Tournaments at {venue.name}</h1>
          <p className="vt-lead">Free to enter. Sign up here, then play in the bar.</p>
        </div>
        {live.length > 0 && <List venue={venue.slug} title="On now" items={live} />}
        {open.length > 0 && <List venue={venue.slug} title="Coming up" items={open} />}
        {live.length + open.length === 0 && (
          <section className="vt-card"><h2>Nothing coming up yet</h2><p>New tournaments appear here as soon as they&apos;re announced.</p></section>
        )}
        {past.length > 0 && <List venue={venue.slug} title="Past winners" items={past} />}
      </main>
      <VenueFooter address={venue.address} />
    </>
  );
}

function List({ venue, title, items }: { venue: string; title: string; items: TournamentListItem[] }) {
  return (
    <section>
      <h2 className="vt-h2">{title}</h2>
      <ul className="vt-events">
        {items.map((t) => (
          <li key={t.slug}>
            <Link href={`/venues/${venue}/${t.slug}`}>
              <span className="vt-muted">{formatLondonDateTime(new Date(t.startsAt))}</span>
              <b>{t.title}</b>
              <span>{t.champion ? `Won by ${t.champion}` : t.status === 'LIVE' ? 'Follow the bracket' : `${t.players} of ${t.maxPlayers} signed up`}</span>
              {t.prize && !t.champion && <span className="vt-tag">{t.prize}</span>}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
