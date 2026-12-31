-- CreateEnum
CREATE TYPE "TournamentStatus" AS ENUM ('OPEN', 'LIVE', 'COMPLETED', 'CANCELLED');

-- CreateTable
CREATE TABLE "venues" (
    "id" UUID NOT NULL,
    "slug" VARCHAR(60) NOT NULL,
    "name" VARCHAR(80) NOT NULL,
    "address" VARCHAR(200),
    "published" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "venues_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "venue_staff" (
    "venue_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "venue_staff_pkey" PRIMARY KEY ("venue_id","user_id")
);

-- CreateTable
CREATE TABLE "venue_tournaments" (
    "id" UUID NOT NULL,
    "venue_id" UUID NOT NULL,
    "slug" VARCHAR(80) NOT NULL,
    "title" VARCHAR(80) NOT NULL,
    "game" VARCHAR(60) NOT NULL,
    "prize" VARCHAR(120),
    "details" VARCHAR(600),
    "starts_at" TIMESTAMP(3) NOT NULL,
    "max_players" INTEGER NOT NULL,
    "status" "TournamentStatus" NOT NULL DEFAULT 'OPEN',
    "draw_seed" VARCHAR(64),
    "started_at" TIMESTAMP(3),
    "completed_at" TIMESTAMP(3),
    "contacts_purged_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "venue_tournaments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tournament_players" (
    "id" UUID NOT NULL,
    "tournament_id" UUID NOT NULL,
    "user_id" UUID,
    "player_name" VARCHAR(20) NOT NULL,
    "name_key" VARCHAR(20) NOT NULL,
    "full_name" VARCHAR(80),
    "email" VARCHAR(255),
    "leave_token" VARCHAR(64),
    "checked_in_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "tournament_players_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tournament_matches" (
    "id" UUID NOT NULL,
    "tournament_id" UUID NOT NULL,
    "round" INTEGER NOT NULL,
    "position" INTEGER NOT NULL,
    "player_a_id" UUID,
    "player_b_id" UUID,
    "score_a" INTEGER,
    "score_b" INTEGER,
    "pens_a" INTEGER,
    "pens_b" INTEGER,
    "winner_id" UUID,
    "bye" BOOLEAN NOT NULL DEFAULT false,
    "walkover" BOOLEAN NOT NULL DEFAULT false,
    "station" VARCHAR(20),
    "called_at" TIMESTAMP(3),
    "completed_at" TIMESTAMP(3),

    CONSTRAINT "tournament_matches_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "uq_venue_slug" ON "venues"("slug");

-- CreateIndex
CREATE INDEX "idx_venue_staff_user" ON "venue_staff"("user_id");

-- CreateIndex
CREATE INDEX "idx_venue_tournament_status" ON "venue_tournaments"("venue_id", "status", "starts_at");

-- CreateIndex
CREATE UNIQUE INDEX "uq_venue_tournament_slug" ON "venue_tournaments"("venue_id", "slug");

-- CreateIndex
CREATE INDEX "idx_tournament_player_user" ON "tournament_players"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "uq_tournament_player_name" ON "tournament_players"("tournament_id", "name_key");

-- CreateIndex
CREATE UNIQUE INDEX "uq_tournament_player_email" ON "tournament_players"("tournament_id", "email");

-- CreateIndex
CREATE UNIQUE INDEX "uq_tournament_player_user" ON "tournament_players"("tournament_id", "user_id");

-- CreateIndex
CREATE UNIQUE INDEX "uq_tournament_match_place" ON "tournament_matches"("tournament_id", "round", "position");

-- AddForeignKey
ALTER TABLE "venue_staff" ADD CONSTRAINT "venue_staff_venue_id_fkey" FOREIGN KEY ("venue_id") REFERENCES "venues"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "venue_staff" ADD CONSTRAINT "venue_staff_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "venue_tournaments" ADD CONSTRAINT "venue_tournaments_venue_id_fkey" FOREIGN KEY ("venue_id") REFERENCES "venues"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tournament_players" ADD CONSTRAINT "tournament_players_tournament_id_fkey" FOREIGN KEY ("tournament_id") REFERENCES "venue_tournaments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tournament_players" ADD CONSTRAINT "tournament_players_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tournament_matches" ADD CONSTRAINT "tournament_matches_tournament_id_fkey" FOREIGN KEY ("tournament_id") REFERENCES "venue_tournaments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tournament_matches" ADD CONSTRAINT "tournament_matches_player_a_id_fkey" FOREIGN KEY ("player_a_id") REFERENCES "tournament_players"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tournament_matches" ADD CONSTRAINT "tournament_matches_player_b_id_fkey" FOREIGN KEY ("player_b_id") REFERENCES "tournament_players"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tournament_matches" ADD CONSTRAINT "tournament_matches_winner_id_fkey" FOREIGN KEY ("winner_id") REFERENCES "tournament_players"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Checks Prisma can't express ---------------------------------------------------

ALTER TABLE "venue_tournaments" ADD CONSTRAINT "chk_venue_tournament_max_players"
  CHECK ("max_players" BETWEEN 2 AND 64);
-- Nobody plays themselves, and a winner is always one of the two players.
ALTER TABLE "tournament_matches" ADD CONSTRAINT "chk_tournament_match_distinct_players"
  CHECK ("player_a_id" <> "player_b_id");
ALTER TABLE "tournament_matches" ADD CONSTRAINT "chk_tournament_match_winner"
  CHECK ("winner_id" IS NULL OR "winner_id" = "player_a_id" OR ("player_b_id" IS NOT NULL AND "winner_id" = "player_b_id"));

-- The first partner venue. Hidden until PlayStake publishes it at /admin/venues.
INSERT INTO "venues" ("id", "slug", "name", "address", "published", "updated_at")
VALUES (gen_random_uuid(), 'platform', 'Platform', '2b Worship Street, Shoreditch, London EC2A 2AH', false, CURRENT_TIMESTAMP);
