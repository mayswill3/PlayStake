// =============================================================================
// PlayStake — Esports sitemap entries
// =============================================================================
// /esports, both hubs, and every published event. Pure, so it's unit-tested
// without a database; src/app/sitemap.ts feeds it from the database.
// =============================================================================

import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/seo";
import { ESPORTS_GAME_SLUGS } from "./games";

export interface SitemapEvent {
  gameSlug: string;
  slug: string;
  published: boolean;
  updatedAt: Date;
}

export function esportsSitemapEntries(events: SitemapEvent[]): MetadataRoute.Sitemap {
  const listed = events.filter(
    (event) => event.published && (ESPORTS_GAME_SLUGS as readonly string[]).includes(event.gameSlug),
  );
  const lastChange = (gameSlug?: string) => {
    const times = listed
      .filter((event) => !gameSlug || event.gameSlug === gameSlug)
      .map((event) => event.updatedAt.getTime());
    return times.length > 0 ? { lastModified: new Date(Math.max(...times)) } : {};
  };

  return [
    {
      url: `${SITE_URL}/esports`,
      changeFrequency: "weekly",
      priority: 0.7,
      ...lastChange(),
    },
    ...ESPORTS_GAME_SLUGS.map((gameSlug) => ({
      url: `${SITE_URL}/esports/${gameSlug}`,
      changeFrequency: "weekly" as const,
      priority: 0.7,
      ...lastChange(gameSlug),
    })),
    ...listed.map((event) => ({
      url: `${SITE_URL}/esports/${event.gameSlug}/${event.slug}`,
      lastModified: event.updatedAt,
      changeFrequency: "monthly" as const,
      priority: 0.5,
    })),
  ];
}
