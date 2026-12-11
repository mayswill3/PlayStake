// =============================================================================
// PlayStake — Esports display formatting
// =============================================================================
// Event dates are stored as dates (no time), at midnight UTC, so everything
// here formats in UTC: a 9 March event reads 9 March wherever it's viewed.
// =============================================================================

const DAY = new Intl.DateTimeFormat("en-GB", { day: "numeric", timeZone: "UTC" });
const DAY_MONTH = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", timeZone: "UTC" });
const FULL = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

/** "8 March 2026", "8–10 March 2026", "28 February – 2 March 2026", … */
export function formatEventDates(start: Date, end: Date | null): string {
  if (!end || end.getTime() === start.getTime()) return FULL.format(start);
  const sameYear = start.getUTCFullYear() === end.getUTCFullYear();
  if (sameYear && start.getUTCMonth() === end.getUTCMonth()) {
    return `${DAY.format(start)}–${FULL.format(end)}`;
  }
  if (sameYear) return `${DAY_MONTH.format(start)} – ${FULL.format(end)}`;
  return `${FULL.format(start)} – ${FULL.format(end)}`;
}

/** "2026-03-08": for <time dateTime>, JSON-LD and the admin form. */
export function isoDay(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/** "Online", "Online · Europe", "Las Vegas, USA", or "To be confirmed". */
export function formatLocation(event: { online: boolean; location: string | null }): string {
  if (event.online) return event.location ? `Online · ${event.location}` : "Online";
  return event.location ?? "To be confirmed";
}

/** "11 December 2026", for "Last updated". UTC, to match isoDay. */
export function formatUpdated(date: Date): string {
  return FULL.format(date);
}

/** The later of the copy's own date and the newest event shown. */
export function latestUpdate(copyUpdated: Date, events: Array<{ updatedAt: Date }>): Date {
  return events.reduce((latest, event) => (event.updatedAt > latest ? event.updatedAt : latest), copyUpdated);
}

interface EventSummaryInput {
  name: string;
  gameName: string;
  status: "UPCOMING" | "COMPLETED";
  startDate: Date;
  endDate: Date | null;
  online: boolean;
  location: string | null;
}

/** "Completed Tekken 8 tournament. 8–10 March 2026, Online." */
export function eventSummary(event: EventSummaryInput): string {
  const kind = event.status === "COMPLETED" ? "Completed" : "Upcoming";
  return `${kind} ${event.gameName} tournament. ${formatEventDates(event.startDate, event.endDate)}, ${formatLocation(event)}.`;
}

export function eventMetaTitle(event: EventSummaryInput): string {
  return event.status === "COMPLETED"
    ? `${event.name}: Results and Final Standings`
    : `${event.name}: Dates and Event Details`;
}

/** Unique per event (it leads with the name), at most 160 characters. */
export function eventMetaDescription(event: EventSummaryInput): string {
  const covers =
    event.status === "COMPLETED" ? "final standings, dates, location and sources" : "dates, location and sources";
  const text = `${event.name} (${event.gameName}): ${covers}. ${formatEventDates(event.startDate, event.endDate)}, ${formatLocation(event)}.`;
  if (text.length <= 160) return text;
  const cut = text.slice(0, 157);
  return `${cut.slice(0, cut.lastIndexOf(" "))}…`;
}
