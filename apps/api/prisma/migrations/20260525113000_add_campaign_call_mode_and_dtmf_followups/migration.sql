-- CreateEnum
CREATE TYPE "CampaignCallMode" AS ENUM ('recorded_ivr', 'live_ai');

-- AlterTable
ALTER TABLE "Campaign"
  ADD COLUMN "callMode" "CampaignCallMode" NOT NULL DEFAULT 'recorded_ivr',
  ADD COLUMN "dtmfFollowUpMessages" JSONB NOT NULL DEFAULT '{}';
