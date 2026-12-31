-- CreateEnum
CREATE TYPE "BetFundingSource" AS ENUM ('PLAYERS', 'PLATFORM');

-- CreateEnum
CREATE TYPE "WeeklyDrawStatus" AS ENUM ('OPEN', 'CLOSED', 'DRAWN', 'CANCELLED');

-- CreateEnum
CREATE TYPE "DrawEntryType" AS ENUM ('FREE', 'PAID');

-- CreateEnum
CREATE TYPE "DrawGameChoice" AS ENUM ('EA_SPORTS_FC_27', 'TEKKEN_8', 'EITHER');

-- CreateEnum
CREATE TYPE "DrawMatchSource" AS ENUM ('DRAW', 'ADMIN');

-- CreateEnum
CREATE TYPE "DrawMatchStatus" AS ENUM ('SCHEDULED', 'PENDING_START', 'STARTED', 'PLAYED', 'LAPSED', 'CANCELLED');

-- AlterEnum
ALTER TYPE "TransactionType" ADD VALUE 'PRIZE_FUNDING';

-- AlterTable
ALTER TABLE "bets" ADD COLUMN     "funding_source" "BetFundingSource" NOT NULL DEFAULT 'PLAYERS';

-- CreateTable
CREATE TABLE "weekly_draws" (
    "id" UUID NOT NULL,
    "week_start" TIMESTAMP(3) NOT NULL,
    "closes_at" TIMESTAMP(3) NOT NULL,
    "status" "WeeklyDrawStatus" NOT NULL DEFAULT 'OPEN',
    "prize_amount" DECIMAL(12,2) NOT NULL,
    "games_per_match" INTEGER NOT NULL,
    "max_matches" INTEGER NOT NULL,
    "entry_mode" VARCHAR(20) NOT NULL DEFAULT 'free',
    "random_seed" VARCHAR(64),
    "entrant_order" JSONB,
    "shuffled_order" JSONB,
    "draw_log" JSONB,
    "drawn_at" TIMESTAMP(3),
    "run_by" VARCHAR(20),
    "run_by_user_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "weekly_draws_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "draw_entries" (
    "id" UUID NOT NULL,
    "draw_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "entry_type" "DrawEntryType" NOT NULL DEFAULT 'FREE',
    "game_choice" "DrawGameChoice" NOT NULL,
    "qualified" BOOLEAN NOT NULL DEFAULT true,
    "skill_score" INTEGER,
    "guaranteed" BOOLEAN NOT NULL DEFAULT false,
    "carried_from_draw_id" UUID,
    "ineligible_reason" VARCHAR(300),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "draw_entries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "draw_matches" (
    "id" UUID NOT NULL,
    "draw_id" UUID,
    "source" "DrawMatchSource" NOT NULL DEFAULT 'DRAW',
    "position" INTEGER,
    "player_a_id" UUID NOT NULL,
    "player_b_id" UUID NOT NULL,
    "game_type" VARCHAR(40) NOT NULL,
    "prize_amount" DECIMAL(12,2) NOT NULL,
    "games_per_match" INTEGER NOT NULL,
    "play_by" TIMESTAMP(3) NOT NULL,
    "status" "DrawMatchStatus" NOT NULL DEFAULT 'SCHEDULED',
    "bet_id" UUID,
    "start_requested_by_id" UUID,
    "start_request_expires_at" TIMESTAMP(3),
    "outcome" "BetOutcome",
    "played_at" TIMESTAMP(3),
    "created_by_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "draw_matches_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "uq_weekly_draw_week_start" ON "weekly_draws"("week_start");

-- CreateIndex
CREATE INDEX "idx_weekly_draw_status_closes" ON "weekly_draws"("status", "closes_at");

-- CreateIndex
CREATE INDEX "idx_draw_entry_user" ON "draw_entries"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "uq_draw_entry_draw_user" ON "draw_entries"("draw_id", "user_id");

-- CreateIndex
CREATE UNIQUE INDEX "uq_draw_match_bet" ON "draw_matches"("bet_id");

-- CreateIndex
CREATE INDEX "idx_draw_match_player_a" ON "draw_matches"("player_a_id", "status");

-- CreateIndex
CREATE INDEX "idx_draw_match_player_b" ON "draw_matches"("player_b_id", "status");

-- CreateIndex
CREATE INDEX "idx_draw_match_status_play_by" ON "draw_matches"("status", "play_by");

-- CreateIndex
CREATE UNIQUE INDEX "uq_draw_match_position" ON "draw_matches"("draw_id", "position");

-- AddForeignKey
ALTER TABLE "draw_entries" ADD CONSTRAINT "draw_entries_draw_id_fkey" FOREIGN KEY ("draw_id") REFERENCES "weekly_draws"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "draw_entries" ADD CONSTRAINT "draw_entries_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "draw_matches" ADD CONSTRAINT "draw_matches_draw_id_fkey" FOREIGN KEY ("draw_id") REFERENCES "weekly_draws"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "draw_matches" ADD CONSTRAINT "draw_matches_player_a_id_fkey" FOREIGN KEY ("player_a_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "draw_matches" ADD CONSTRAINT "draw_matches_player_b_id_fkey" FOREIGN KEY ("player_b_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "draw_matches" ADD CONSTRAINT "draw_matches_bet_id_fkey" FOREIGN KEY ("bet_id") REFERENCES "bets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Checks Prisma can't express ---------------------------------------------------

-- A player can never be drawn against themselves.
ALTER TABLE "draw_matches" ADD CONSTRAINT "chk_draw_match_distinct_players"
  CHECK ("player_a_id" <> "player_b_id");
ALTER TABLE "draw_matches" ADD CONSTRAINT "chk_draw_match_prize_positive"
  CHECK ("prize_amount" > 0);
ALTER TABLE "draw_matches" ADD CONSTRAINT "chk_draw_match_games"
  CHECK ("games_per_match" BETWEEN 1 AND 15);

ALTER TABLE "weekly_draws" ADD CONSTRAINT "chk_weekly_draw_window"
  CHECK ("closes_at" > "week_start");
ALTER TABLE "weekly_draws" ADD CONSTRAINT "chk_weekly_draw_prize"
  CHECK ("prize_amount" > 0);
ALTER TABLE "weekly_draws" ADD CONSTRAINT "chk_weekly_draw_games"
  CHECK ("games_per_match" BETWEEN 1 AND 15);
ALTER TABLE "weekly_draws" ADD CONSTRAINT "chk_weekly_draw_max_matches"
  CHECK ("max_matches" >= 0);

-- Entry is free. PAID is reserved for a later paid route; until a migration
-- deliberately drops this check, the database refuses any other entry type.
ALTER TABLE "draw_entries" ADD CONSTRAINT "chk_draw_entry_free"
  CHECK ("entry_type" = 'FREE');
