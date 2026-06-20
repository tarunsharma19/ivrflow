-- Add per-campaign telephony provider selection.
CREATE TYPE "TelephonyProvider" AS ENUM ('plivo', 'twilio');

ALTER TABLE "Campaign"
ADD COLUMN "telephonyProvider" "TelephonyProvider" NOT NULL DEFAULT 'plivo';

ALTER TABLE "CallAttempt"
ADD COLUMN "provider" "TelephonyProvider" NOT NULL DEFAULT 'plivo',
ADD COLUMN "providerCallId" TEXT;

UPDATE "CallAttempt"
SET "providerCallId" = "plivoCallUuid"
WHERE "plivoCallUuid" IS NOT NULL
  AND "providerCallId" IS NULL;

CREATE INDEX "CallAttempt_provider_providerCallId_idx"
ON "CallAttempt"("provider", "providerCallId");
