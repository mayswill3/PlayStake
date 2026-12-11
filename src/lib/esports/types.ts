// =============================================================================
// PlayStake — Esports event types
// =============================================================================
// What the public pages and the admin work with. Standings and sources are
// stored as JSON on EsportsEvent; they are read back through the same Zod
// schemas the admin form is checked with, so a malformed row is dropped
// rather than breaking the page.
//
// Standings are plain text by design: placing, name, team, country. No player
// photos, profile pages or social links anywhere in the esports section, since
// UK gambling advertising rules restrict featuring people under 25.
// TODO(compliance): take advice before any automated import of results (Phase 2).
// =============================================================================

import { z } from "zod";
import { esportsSourceSchema, esportsStandingSchema } from "@/lib/validation/schemas";

export type EsportsStanding = z.infer<typeof esportsStandingSchema>;
export type EsportsSource = z.infer<typeof esportsSourceSchema>;
export type EsportsEventStatusValue = "UPCOMING" | "COMPLETED";

export interface EsportsEventView {
  id: string;
  slug: string;
  name: string;
  gameSlug: string;
  gameName: string;
  /** Dates only, at midnight UTC. */
  startDate: Date;
  endDate: Date | null;
  online: boolean;
  location: string | null;
  organiser: string | null;
  prizePool: string | null;
  status: EsportsEventStatusValue;
  standings: EsportsStanding[];
  recap: string | null;
  sources: EsportsSource[];
  published: boolean;
  updatedAt: Date;
}

/** Each valid row of a stored JSON list; anything malformed is skipped. */
function parseRows<T>(schema: z.ZodType<T>, value: unknown): T[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((row) => {
    const parsed = schema.safeParse(row);
    return parsed.success ? [parsed.data] : [];
  });
}

export function parseStandings(value: unknown): EsportsStanding[] {
  return parseRows(esportsStandingSchema, value);
}

export function parseSources(value: unknown): EsportsSource[] {
  return parseRows(esportsSourceSchema, value);
}

export function eventPath(event: { gameSlug: string; slug: string }): `/esports/${string}` {
  return `/esports/${event.gameSlug}/${event.slug}`;
}
