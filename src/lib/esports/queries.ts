// =============================================================================
// PlayStake — Esports reads for the public pages and the sitemap
// =============================================================================
// Public reads only ever see published events. Each page renders on request,
// so an edit in /admin/esports shows straight away.
// =============================================================================

import { cache } from "react";
import { EsportsEventStatus, type Prisma } from "../../../generated/prisma/client";
import { prisma } from "@/lib/db/client";
import { parseSources, parseStandings, type EsportsEventView } from "./types";
import type { SitemapEvent } from "./sitemap";

const withGame = { game: { select: { slug: true, name: true } } } satisfies Prisma.EsportsEventInclude;

type EventRow = Prisma.EsportsEventGetPayload<{ include: typeof withGame }>;

export function toEventView(row: EventRow): EsportsEventView {
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    gameSlug: row.game.slug,
    gameName: row.game.name,
    startDate: row.startDate,
    endDate: row.endDate,
    online: row.online,
    location: row.location,
    organiser: row.organiser,
    prizePool: row.prizePool,
    status: row.status,
    standings: parseStandings(row.standings),
    recap: row.recap,
    sources: parseSources(row.sources),
    published: row.published,
    updatedAt: row.updatedAt,
  };
}

/** Soonest first. */
export async function listUpcomingEvents(options: { gameSlug?: string; take?: number } = {}) {
  const rows = await prisma.esportsEvent.findMany({
    where: {
      published: true,
      status: EsportsEventStatus.UPCOMING,
      ...(options.gameSlug ? { game: { slug: options.gameSlug } } : {}),
    },
    include: withGame,
    orderBy: [{ startDate: "asc" }, { name: "asc" }],
    take: options.take,
  });
  return rows.map(toEventView);
}

/** Most recent first. */
export async function listCompletedEvents(options: { gameSlug?: string; take?: number } = {}) {
  const rows = await prisma.esportsEvent.findMany({
    where: {
      published: true,
      status: EsportsEventStatus.COMPLETED,
      ...(options.gameSlug ? { game: { slug: options.gameSlug } } : {}),
    },
    include: withGame,
    orderBy: [{ startDate: "desc" }, { name: "asc" }],
    take: options.take,
  });
  return rows.map(toEventView);
}

/** A published event, or null. Cached per request (metadata and page share it). */
export const getPublishedEvent = cache(async (gameSlug: string, slug: string) => {
  const row = await prisma.esportsEvent.findFirst({
    where: { slug, published: true, game: { slug: gameSlug } },
    include: withGame,
  });
  return row ? toEventView(row) : null;
});

/** Other published events for the same game, newest first. */
export async function listOtherEvents(gameSlug: string, excludeId: string, take = 4) {
  const rows = await prisma.esportsEvent.findMany({
    where: { published: true, game: { slug: gameSlug }, id: { not: excludeId } },
    include: withGame,
    orderBy: [{ startDate: "desc" }, { name: "asc" }],
    take,
  });
  return rows.map(toEventView);
}

export async function listSitemapEvents(): Promise<SitemapEvent[]> {
  const rows = await prisma.esportsEvent.findMany({
    where: { published: true },
    select: { slug: true, published: true, updatedAt: true, game: { select: { slug: true } } },
  });
  return rows.map((row) => ({
    gameSlug: row.game.slug,
    slug: row.slug,
    published: row.published,
    updatedAt: row.updatedAt,
  }));
}
