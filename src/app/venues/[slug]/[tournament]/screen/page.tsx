import type { Metadata } from 'next';
import QRCode from 'qrcode';
import { BigScreen } from '@/components/tournaments/BigScreen';
import { appUrl } from '@/lib/email/layout';
import { loadTournament } from '@/lib/tournaments/page';

export const metadata: Metadata = { title: 'Big screen' };

/** For the venue's TV. Updates itself every few seconds. */
export default async function ScreenPage({ params }: { params: Promise<{ slug: string; tournament: string }> }) {
  const { slug, tournament } = await params;
  const { venue, snapshot } = await loadTournament(slug, tournament);
  const qr = await QRCode.toString(appUrl(`/venues/${venue.slug}/${tournament}`), { type: 'svg', margin: 1 });
  // Short enough to type by hand: the venue's page lists the tournament.
  const link = appUrl(`/venues/${venue.slug}`).replace(/^https?:\/\//, '');
  return <BigScreen initial={snapshot} qr={qr} link={link} />;
}
