import Link from 'next/link';
import { formatEventDates, formatLocation, isoDay } from '@/lib/esports/format';
import { eventPath, type EsportsEventView } from '@/lib/esports/types';

/**
 * Events as a list of links. Divs with list roles rather than <ul>, so the
 * bullet styling LegalSection gives every <ul> doesn't apply.
 */
export function EventList({
  events,
  empty,
  showGame = false,
}: {
  events: EsportsEventView[];
  empty: string;
  showGame?: boolean;
}) {
  if (events.length === 0) {
    return <p>{empty}</p>;
  }

  return (
    <div role="list" className="grid gap-3">
      {events.map((event) => (
        <div role="listitem" key={event.id}>
          <Link
            href={eventPath(event)}
            className="block rounded-xl border border-[var(--ps-border-light)] p-4 transition-colors hover:border-[var(--ps-lime)] dark:border-[var(--ps-border-dark)]"
          >
            <h3 className="font-display text-base font-bold text-ps-text dark:text-ps-text-on-dark">
              {event.name}
            </h3>
            <p className="mt-1 text-sm font-normal text-ps-muted dark:text-ps-muted-on-dark">
              {showGame && <>{event.gameName} · </>}
              <time dateTime={isoDay(event.startDate)}>
                {formatEventDates(event.startDate, event.endDate)}
              </time>
              {' · '}
              {formatLocation(event)}
            </p>
          </Link>
        </div>
      ))}
    </div>
  );
}
