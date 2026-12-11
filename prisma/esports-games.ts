// The two EsportsGame rows behind /esports/eafc and /esports/tekken-8. Safe to
// run any number of times, in any environment: it only creates or renames the
// two games, and never touches events.
import type { PrismaClient } from "../generated/prisma/client.js";
import { ESPORTS_GAMES } from "../src/lib/esports/games.js";

export async function seedEsportsGames(prisma: PrismaClient): Promise<number> {
  for (const game of ESPORTS_GAMES) {
    await prisma.esportsGame.upsert({
      where: { slug: game.slug },
      create: { slug: game.slug, name: game.name },
      update: { name: game.name },
    });
  }
  return ESPORTS_GAMES.length;
}
