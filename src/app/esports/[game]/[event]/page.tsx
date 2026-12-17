import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { LegalPage, LegalSection } from '@/components/legal/LegalPage';
import { Breadcrumbs, EsportsNotice, JsonLd } from '@/components/esports/EsportsChrome';
import { EventList } from '@/components/esports/EventList';
import {
  eventMetaDescription,
  eventMetaTitle,
  eventSummary,
  formatEventDates,
  formatLocation,
  formatUpdated,
  isoDay,
} from '@/lib/esports/format';
import { getPublishedEvent, listOtherEvents } from '@/lib/esports/queries';
import { breadcrumbListJsonLd, sportsEventJsonLd, type Crumb } from '@/lib/esports/structured-data';
import { eventPath, type EsportsEventView } from '@/lib/esports/types';
import { createPublicMetadata } from '@/lib/seo';

// Rendered on each request from the database, so admin edits show at once.
export const dynamic = 'force-dynamic';

type Params = { params: Promise<{ game: string; event: string }> };

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { game, event: slug } = await params;
  const event = await getPublishedEvent(game, slug);
  if (!event) return {};
  return createPublicMetadata({
    title: eventMetaTitle(event),
    description: eventMetaDescription(event),
    path: eventPath(event),
  });
}

function hostname(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}

const th = 'px-3 py-3 font-display text-xs font-bold uppercase tracking-[0.08em] sm:px-4';
const td = 'px-3 py-3 leading-6 text-ps-muted dark:text-ps-muted-on-dark sm:px-4';

/**
 * Plain text only. On phones, team and country sit under the name instead of
 * in their own columns, so nothing is cut off.
 */
function StandingsTable({ event }: { event: EsportsEventView }) {
  const hasTeam = event.standings.some((row) => row.team);
  const hasCountry = event.standings.some((row) => row.country);
  return (
    <div className="overflow-x-auto rounded-xl border border-[var(--ps-border-light)] dark:border-[var(--ps-border-dark)]">
      <table className="w-full border-collapse text-left text-sm">
        <thead className="bg-ps-paper-elevated text-ps-text dark:bg-ps-ink-3 dark:text-ps-text-on-dark">
          <tr>
            <th scope="col" className={`${th} w-24`}>Placing</th>
            <th scope="col" className={th}>Player</th>
            {hasTeam && <th scope="col" className={`${th} hidden sm:table-cell`}>Team</th>}
            {hasCountry && <th scope="col" className={`${th} hidden sm:table-cell`}>Country</th>}
          </tr>
        </thead>
        <tbody className="divide-y divide-[var(--ps-border-light)] dark:divide-[var(--ps-border-dark)]">
          {event.standings.map((row, index) => {
            const extra = [row.team, row.country].filter(Boolean).join(' · ');
            return (
              <tr key={index} className="align-top">
                <td className={td}>{row.placing}</td>
                <td className={td}>
                  <span className="text-ps-text dark:text-ps-text-on-dark">{row.name}</span>
                  {extra && <span className="block text-xs sm:hidden">{extra}</span>}
                </td>
                {hasTeam && <td className={`${td} hidden sm:table-cell`}>{row.team}</td>}
                {hasCountry && <td className={`${td} hidden sm:table-cell`}>{row.country}</td>}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export default async function EsportsEventPage({ params }: Params) {
  const { game, event: slug } = await params;
  const event = await getPublishedEvent(game, slug);
  if (!event) notFound();

  const path = eventPath(event);
  const others = await listOtherEvents(event.gameSlug, event.id);
  const completed = event.status === 'COMPLETED';

  const crumbs: Crumb[] = [
    { name: 'Home', path: '/' },
    { name: 'Esports', path: '/esports' },
    { name: event.gameName, path: `/esports/${event.gameSlug}` },
    { name: event.name, path },
  ];

  // Sections appear only when there's something to show; number them in order.
  const sections = [
    { id: 'details', label: 'Event details' },
    { id: 'standings', label: completed ? 'Final standings' : 'Standings' },
    ...(event.recap ? [{ id: 'recap', label: completed ? 'Recap' : 'About this event' }] : []),
    { id: 'sources', label: 'Sources' },
    { id: 'more', label: `More ${event.gameName} events` },
  ];
  const number = (id: string) => String(sections.findIndex((section) => section.id === id) + 1).padStart(2, '0');
  const title = (id: string) => sections.find((section) => section.id === id)!.label;

  const details: Array<[string, React.ReactNode]> = [
    ['Game', <Link key="game" href={`/esports/${event.gameSlug}`}>{event.gameName}</Link>],
    [
      'Dates',
      <time key="dates" dateTime={isoDay(event.startDate)}>
        {formatEventDates(event.startDate, event.endDate)}
      </time>,
    ],
    ['Location', formatLocation(event)],
    ...(event.organiser ? [['Organiser', event.organiser] as [string, React.ReactNode]] : []),
    ...(event.prizePool ? [['Prize pool (as announced)', event.prizePool] as [string, React.ReactNode]] : []),
    ['Status', completed ? 'Completed' : 'Upcoming'],
  ];

  return (
    <>
      <JsonLd
        data={[
          breadcrumbListJsonLd(crumbs),
          sportsEventJsonLd(event, { path, description: eventMetaDescription(event) }),
        ]}
      />
      <LegalPage
        eyebrow={`${event.gameName} event`}
        title={event.name}
        summary={eventSummary(event)}
        lastUpdated={formatUpdated(event.updatedAt)}
        lastUpdatedIso={isoDay(event.updatedAt)}
        toc={sections}
        breadcrumbs={<Breadcrumbs crumbs={crumbs} />}
        showPolicyLinks={false}
      >
        <LegalSection id="details" number={number('details')} title={title('details')}>
          <dl className="grid gap-x-6 gap-y-2 sm:grid-cols-[200px_minmax(0,1fr)]">
            {details.map(([label, value]) => (
              <div key={label} className="contents">
                <dt className="font-semibold text-ps-text dark:text-ps-text-on-dark">{label}</dt>
                <dd className="mb-2 sm:mb-0">{value}</dd>
              </div>
            ))}
          </dl>
        </LegalSection>

        <LegalSection id="standings" number={number('standings')} title={title('standings')}>
          {event.standings.length > 0 ? (
            <StandingsTable event={event} />
          ) : (
            <p>
              {completed
                ? 'The final standings have not been added yet.'
                : 'Standings will be added after the event.'}
            </p>
          )}
        </LegalSection>

        {event.recap && (
          <LegalSection id="recap" number={number('recap')} title={title('recap')}>
            {event.recap
              .split(/\n\s*\n/)
              .map((paragraph) => paragraph.trim())
              .filter(Boolean)
              .map((paragraph, index) => (
                <p key={index}>{paragraph}</p>
              ))}
          </LegalSection>
        )}

        <LegalSection id="sources" number={number('sources')} title={title('sources')}>
          {event.sources.length > 0 ? (
            <ul>
              {event.sources.map((source) => (
                <li key={source.url}>
                  <a href={source.url} target="_blank" rel="noopener noreferrer">
                    {source.label}
                  </a>{' '}
                  ({hostname(source.url)})
                </li>
              ))}
            </ul>
          ) : (
            <p>No sources have been added yet.</p>
          )}
          <p>
            Spotted a mistake? Email <a href="mailto:support@playstake.org">support@playstake.org</a> and
            we&apos;ll correct it.
          </p>
        </LegalSection>

        <LegalSection id="more" number={number('more')} title={title('more')}>
          <EventList events={others} empty={`No other ${event.gameName} events have been published yet.`} />
          <p>
            See all <Link href={`/esports/${event.gameSlug}`}>{event.gameName} esports events</Link>, or{' '}
            <Link href="/esports">all esports events</Link>.
          </p>
        </LegalSection>

        <EsportsNotice />
      </LegalPage>
    </>
  );
}
