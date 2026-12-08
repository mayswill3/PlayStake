-- AlterTable
ALTER TABLE "beta_signups" ADD COLUMN     "campaign" VARCHAR(50),
ADD COLUMN     "invited_at" TIMESTAMP(3),
ADD COLUMN     "medium" VARCHAR(50),
ADD COLUMN     "source" VARCHAR(50),
ADD COLUMN     "unsubscribe_token" UUID NOT NULL DEFAULT gen_random_uuid();

-- CreateIndex
CREATE UNIQUE INDEX "beta_signups_unsubscribe_token_key" ON "beta_signups"("unsubscribe_token");

