import type { Metadata } from 'next';
import Link from 'next/link';
import { VenueFooter, VenueHeader } from '@/components/tournaments/VenueHeader';
import { formatLondonDateTime } from '@/lib/draws/london-time';
import { loadVenueForStaff } from '@/lib/tournaments/page';
import { listTournaments } from '@/lib/tournaments/views';

export const metadata: Metadata = { title: 'Run tournaments' };

const STATUS = { OPEN: 'Sign-ups open', LIVE: 'In progress', COMPLETED: 'Finished', CANCELLED: 'Cancelled' };

export default async function ManagePage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { venue } = await loadVenueForStaff(slug, `/venues/${slug}/manage`);
  const all = await listTournaments(venue.id);
  return (
    <>
      <VenueHeader slug={venue.slug} name={venue.name} />
      <main className="vt-main" id="main-content">
        <div className="vt-desk-head">
          <h1 className="vt-title is-small">Run tournaments</h1>
          <Link className="vt-btn" href={`/venues/${venue.slug}/manage/new`}>New tournament</Link>
        </div>
        {!venue.published && <p className="vt-note">Only you and PlayStake can see these pages for now. PlayStake switches them on for the public.</p>}
        {all.length === 0 ? (
          <section className="vt-card"><h2>No tournaments yet</h2><p>Create one, put the sign-up code on the big screen, and start the draw when everyone&apos;s here.</p></section>
        ) : (
          <ul className="vt-events">
            {all.map((t) => (
              <li key={t.slug}>
                <Link href={`/venues/${venue.slug}/manage/${t.slug}`}>
                  <span className="vt-muted">{formatLondonDateTime(new Date(t.startsAt))}</span>
                  <b>{t.title}</b>
                  <span>{t.players} of {t.maxPlayers} players</span>
                  <span className="vt-tag">{t.champion ? `Won by ${t.champion}` : STATUS[t.status]}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </main>
      <VenueFooter address={venue.address} />
    </>
  );
}
