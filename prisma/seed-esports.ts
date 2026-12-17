/**
 * npm run db:seed:esports — create the two esports games (EA SPORTS FC and
 * Tekken 8) and nothing else. No event data: events are entered by hand at
 * /admin/esports. Safe for production; run once after the migration deploys.
 */
import "dotenv/config";
import { PrismaClient } from "../generated/prisma/client.js";
import { PrismaPg } from "@prisma/adapter-pg";
import { seedEsportsGames } from "./esports-games.js";

const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }),
});

seedEsportsGames(prisma)
  .then(async (count) => {
    console.log(`Esports games ready: ${count}`);
    await prisma.$disconnect();
  })
  .catch(async (error) => {
    console.error("Esports seed failed:", error);
    await prisma.$disconnect();
    process.exit(1);
  });
