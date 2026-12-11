import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { LegalPage, LegalSection } from '@/components/legal/LegalPage';
import { FaqList } from '@/components/landing/faq';
import { Breadcrumbs, EsportsNotice, JsonLd } from '@/components/esports/EsportsChrome';
import { EventList } from '@/components/esports/EventList';
import { formatUpdated, isoDay, latestUpdate } from '@/lib/esports/format';
import { ESPORTS_COPY_UPDATED, esportsHub } from '@/lib/esports/hubs';
import { listCompletedEvents, listUpcomingEvents } from '@/lib/esports/queries';
import { breadcrumbListJsonLd, faqPageJsonLd, type Crumb } from '@/lib/esports/structured-data';
import { createPublicMetadata } from '@/lib/seo';

// Rendered on each request from the database, so admin edits show at once.
export const dynamic = 'force-dynamic';

type Params = { params: Promise<{ game: string }> };

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const hub = esportsHub((await params).game);
  if (!hub) return {};
  return createPublicMetadata({ title: hub.title, description: hub.description, path: `/esports/${hub.slug}` });
}

const toc = [
  { id: 'overview', label: 'Overview' },
  { id: 'upcoming', label: 'Upcoming events' },
  { id: 'results', label: 'Recent results' },
  { id: 'play', label: 'Play on PlayStake' },
  { id: 'faq', label: 'Questions' },
];

export default async function EsportsHubPage({ params }: Params) {
  const hub = esportsHub((await params).game);
  if (!hub) notFound();

  const [upcoming, results] = await Promise.all([
    listUpcomingEvents({ gameSlug: hub.slug }),
    listCompletedEvents({ gameSlug: hub.slug }),
  ]);
  const updated = latestUpdate(ESPORTS_COPY_UPDATED, [...upcoming, ...results]);

  const crumbs: Crumb[] = [
    { name: 'Home', path: '/' },
    { name: 'Esports', path: '/esports' },
    { name: hub.name, path: `/esports/${hub.slug}` },
  ];

  return (
    <>
      <JsonLd data={[breadcrumbListJsonLd(crumbs), faqPageJsonLd(hub.faqs)]} />
      <LegalPage
        eyebrow="Esports"
        title={`${hub.name} esports`}
        summary={hub.summary}
        lastUpdated={formatUpdated(updated)}
        lastUpdatedIso={isoDay(updated)}
        toc={toc}
        breadcrumbs={<Breadcrumbs crumbs={crumbs} />}
        showPolicyLinks={false}
      >
        <LegalSection id="overview" number="01" title="Overview">
          {hub.intro.map((paragraph) => (
            <p key={paragraph}>{paragraph}</p>
          ))}
        </LegalSection>

        <LegalSection id="upcoming" number="02" title="Upcoming events">
          <EventList events={upcoming} empty={`No upcoming ${hub.name} events have been published yet.`} />
        </LegalSection>

        <LegalSection id="results" number="03" title="Recent results">
          <EventList events={results} empty={`No ${hub.name} results have been published yet.`} />
        </LegalSection>

        <LegalSection id="play" number="04" title={`Play ${hub.name} on PlayStake`}>
          <p>{hub.playIntro}</p>
          <p>
            <Link href={`/games/${hub.playGuideSlug}`}>{hub.playGuideLabel}</Link>
          </p>
        </LegalSection>

        <LegalSection id="faq" number="05" title="Questions">
          <FaqList items={hub.faqs} />
          <p className="mt-4">
            See <Link href="/esports">all esports events</Link>, or the <Link href="/faq">PlayStake FAQ</Link>.
          </p>
        </LegalSection>

        <EsportsNotice />
      </LegalPage>
    </>
  );
}
