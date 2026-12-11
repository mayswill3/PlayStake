// =============================================================================
// PlayStake — Esports games
// =============================================================================
// The two games with an esports hub (/esports/<slug>). The prisma/seed-esports
// script creates one EsportsGame row for each; the hub copy lives in ./hubs.
// No imports, so the seed script can use this file directly.
// =============================================================================

export const ESPORTS_GAMES = [
  {
    slug: "eafc",
    name: "EA SPORTS FC",
    /** The game guide at /games/<slug>, for playing this game on PlayStake. */
    playGuideSlug: "ea-sports-fc-27",
  },
  {
    slug: "tekken-8",
    name: "Tekken 8",
    playGuideSlug: "tekken-8",
  },
] as const;

export type EsportsGameSlug = (typeof ESPORTS_GAMES)[number]["slug"];

export const ESPORTS_GAME_SLUGS: readonly EsportsGameSlug[] = ESPORTS_GAMES.map((game) => game.slug);

export function isEsportsGameSlug(value: unknown): value is EsportsGameSlug {
  return typeof value === "string" && (ESPORTS_GAME_SLUGS as readonly string[]).includes(value);
}

/** The esports hub for a game guide slug (/games/<slug>), if it has one. */
export function esportsHubForGuide(guideSlug: string): (typeof ESPORTS_GAMES)[number] | null {
  return ESPORTS_GAMES.find((game) => game.playGuideSlug === guideSlug) ?? null;
}
