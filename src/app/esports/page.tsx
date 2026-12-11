import type { Metadata } from 'next';
import Link from 'next/link';
import { LegalPage, LegalSection } from '@/components/legal/LegalPage';
import { Breadcrumbs, EsportsNotice, JsonLd } from '@/components/esports/EsportsChrome';
import { EventList } from '@/components/esports/EventList';
import { formatUpdated, isoDay, latestUpdate } from '@/lib/esports/format';
import { ESPORTS_COPY_UPDATED, ESPORTS_HUBS, ESPORTS_INDEX } from '@/lib/esports/hubs';
import { listCompletedEvents, listUpcomingEvents } from '@/lib/esports/queries';
import { breadcrumbListJsonLd, type Crumb } from '@/lib/esports/structured-data';
import { createPublicMetadata } from '@/lib/seo';

// Rendered on each request from the database, so admin edits show at once.
export const dynamic = 'force-dynamic';

export const metadata: Metadata = createPublicMetadata({
  title: ESPORTS_INDEX.title,
  description: ESPORTS_INDEX.description,
  path: '/esports',
});

const LIST_LENGTH = 6;

const crumbs: Crumb[] = [
  { name: 'Home', path: '/' },
  { name: 'Esports', path: '/esports' },
];

const toc = [
  { id: 'games', label: 'Games' },
  { id: 'results', label: 'Latest results' },
  { id: 'upcoming', label: 'Coming up' },
  { id: 'about', label: 'About these pages' },
];

export default async function EsportsIndexPage() {
  const [results, upcoming] = await Promise.all([
    listCompletedEvents({ take: LIST_LENGTH }),
    listUpcomingEvents({ take: LIST_LENGTH }),
  ]);
  const updated = latestUpdate(ESPORTS_COPY_UPDATED, [...results, ...upcoming]);

  return (
    <>
      <JsonLd data={breadcrumbListJsonLd(crumbs)} />
      <LegalPage
        eyebrow="Esports"
        title="Esports results and events"
        summary={ESPORTS_INDEX.summary}
        lastUpdated={formatUpdated(updated)}
        lastUpdatedIso={isoDay(updated)}
        toc={toc}
        breadcrumbs={<Breadcrumbs crumbs={crumbs} />}
        showPolicyLinks={false}
      >
        <LegalSection id="games" number="01" title="Games">
          <div role="list" className="grid gap-4 sm:grid-cols-2">
            {ESPORTS_HUBS.map((hub) => (
              <div role="listitem" key={hub.slug}>
                <Link
                  href={`/esports/${hub.slug}`}
                  className="block h-full rounded-xl border border-[var(--ps-border-light)] p-4 transition-colors hover:border-[var(--ps-lime)] dark:border-[var(--ps-border-dark)]"
                >
                  <h3 className="font-display text-lg font-bold text-ps-text dark:text-ps-text-on-dark">
                    {hub.name}
                  </h3>
                  <p className="mt-1 text-sm font-normal text-ps-muted dark:text-ps-muted-on-dark">{hub.blurb}</p>
                  <p className="mt-2 text-sm">{hub.name} results and events</p>
                </Link>
              </div>
            ))}
          </div>
        </LegalSection>

        <LegalSection id="results" number="02" title="Latest results">
          <EventList events={results} showGame empty="No results have been published yet." />
        </LegalSection>

        <LegalSection id="upcoming" number="03" title="Coming up">
          <EventList events={upcoming} showGame empty="No upcoming events have been published yet." />
        </LegalSection>

        <LegalSection id="about" number="04" title="About these pages">
          {ESPORTS_INDEX.about.map((paragraph) => (
            <p key={paragraph}>{paragraph}</p>
          ))}
          <p>
            To play these games yourself, see <Link href="/games">games on PlayStake</Link>.
          </p>
        </LegalSection>

        <EsportsNotice />
      </LegalPage>
    </>
  );
}
