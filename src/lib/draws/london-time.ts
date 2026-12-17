// =============================================================================
// PlayStake — Europe/London time for the weekly draw
// =============================================================================
// Built on Intl, so it follows the clock changes (BST from the last Sunday in
// March, GMT from the last Sunday in October) without a date library. Every
// Date here is a real instant; "wall clock" means what a clock in London shows.
// =============================================================================

import { DRAW_CONFIG, DRAW_TIME_ZONE } from "./config";

export interface LondonParts {
  year: number;
  /** 1–12 */
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
  /** 1 = Monday … 7 = Sunday */
  isoWeekday: number;
}

const partsFormatter = new Intl.DateTimeFormat("en-GB", {
  timeZone: DRAW_TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
  weekday: "short",
});

const WEEKDAYS: Record<string, number> = { Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6, Sun: 7 };

/** What a clock in London shows at this instant. */
export function londonParts(date: Date): LondonParts {
  const parts: Record<string, string> = {};
  for (const part of partsFormatter.formatToParts(date)) parts[part.type] = part.value;
  return {
    year: Number(parts.year),
    month: Number(parts.month),
    day: Number(parts.day),
    hour: Number(parts.hour),
    minute: Number(parts.minute),
    second: Number(parts.second),
    isoWeekday: WEEKDAYS[parts.weekday] ?? 0,
  };
}

/** London's offset from UTC at this instant, in ms (0 in GMT, 3,600,000 in BST). */
function londonOffsetMs(date: Date): number {
  const p = londonParts(date);
  const wallAsUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return wallAsUtc - Math.floor(date.getTime() / 1000) * 1000;
}

/**
 * The instant a London clock shows this date and time. Month is 1–12; day may
 * overflow (32 March is 1 April). In the hour the clocks skip, the result is
 * an hour later; in the hour that repeats, it's the second (GMT) occurrence.
 * The draw's own times (Monday 00:00, Sunday 20:00) are never in either.
 */
export function londonWallTimeToUtc(
  year: number,
  month: number,
  day: number,
  hour = 0,
  minute = 0,
): Date {
  const wallAsUtc = Date.UTC(year, month - 1, day, hour, minute);
  // Guess with the offset at the wall time read as UTC, then correct once with
  // the offset at the guess: enough for a one-hour daylight-saving shift.
  const first = wallAsUtc - londonOffsetMs(new Date(wallAsUtc));
  return new Date(wallAsUtc - londonOffsetMs(new Date(first)));
}

/** Same London wall-clock time, a whole number of calendar days later. */
export function addLondonDays(date: Date, days: number): Date {
  const p = londonParts(date);
  return londonWallTimeToUtc(p.year, p.month, p.day + days, p.hour, p.minute);
}

/** Monday 00:00 London (by default) of the draw week containing this instant. */
export function drawWeekStartFor(date: Date): Date {
  const { isoWeekday, hour, minute } = DRAW_CONFIG.weekStarts;
  const p = londonParts(date);
  let daysBack = (p.isoWeekday - isoWeekday + 7) % 7;
  // Before the start time on the start day itself, it's still last week.
  if (daysBack === 0 && (p.hour < hour || (p.hour === hour && p.minute < minute))) daysBack = 7;
  return londonWallTimeToUtc(p.year, p.month, p.day - daysBack, hour, minute);
}

/** When entries close for the draw week that starts at weekStart. */
export function drawClosesAtFor(weekStart: Date): Date {
  const start = londonParts(weekStart);
  const { isoWeekday, hour, minute } = DRAW_CONFIG.entriesClose;
  const daysAhead = (isoWeekday - start.isoWeekday + 7) % 7;
  return londonWallTimeToUtc(start.year, start.month, start.day + daysAhead, hour, minute);
}

/** The start of the draw week after the one starting at weekStart. */
export function nextDrawWeekStart(weekStart: Date): Date {
  return addLondonDays(weekStart, 7);
}

const longFormatter = new Intl.DateTimeFormat("en-GB", {
  timeZone: DRAW_TIME_ZONE,
  weekday: "long",
  day: "numeric",
  month: "long",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

const dayFormatter = new Intl.DateTimeFormat("en-GB", {
  timeZone: DRAW_TIME_ZONE,
  day: "numeric",
  month: "long",
  year: "numeric",
});

/** "Sunday 22 December at 20:00" in London time. */
export function formatLondonDateTime(date: Date): string {
  const parts: Record<string, string> = {};
  for (const part of longFormatter.formatToParts(date)) parts[part.type] = part.value;
  return `${parts.weekday} ${parts.day} ${parts.month} at ${parts.hour}:${parts.minute}`;
}

/** "22 December 2026" in London time. */
export function formatLondonDay(date: Date): string {
  return dayFormatter.format(date);
}
