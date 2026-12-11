-- CreateEnum
CREATE TYPE "EsportsEventStatus" AS ENUM ('UPCOMING', 'COMPLETED');

-- CreateTable
CREATE TABLE "esports_games" (
    "id" UUID NOT NULL,
    "slug" VARCHAR(50) NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "esports_games_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "esports_events" (
    "id" UUID NOT NULL,
    "game_id" UUID NOT NULL,
    "slug" VARCHAR(120) NOT NULL,
    "name" VARCHAR(200) NOT NULL,
    "start_date" DATE NOT NULL,
    "end_date" DATE,
    "online" BOOLEAN NOT NULL DEFAULT false,
    "location" VARCHAR(200),
    "organiser" VARCHAR(200),
    "prize_pool" VARCHAR(100),
    "status" "EsportsEventStatus" NOT NULL DEFAULT 'UPCOMING',
    "standings" JSONB NOT NULL DEFAULT '[]',
    "recap" TEXT,
    "sources" JSONB NOT NULL DEFAULT '[]',
    "published" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "esports_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "esports_games_slug_key" ON "esports_games"("slug");

-- CreateIndex
CREATE INDEX "idx_esports_event_listing" ON "esports_events"("published", "status", "start_date");

-- CreateIndex
CREATE UNIQUE INDEX "uq_esports_event_game_slug" ON "esports_events"("game_id", "slug");

-- AddForeignKey
ALTER TABLE "esports_events" ADD CONSTRAINT "esports_events_game_id_fkey" FOREIGN KEY ("game_id") REFERENCES "esports_games"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
