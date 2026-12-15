ALTER TABLE "User" ADD COLUMN "telegramEnabled" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "telegramVersion" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "TelegramLinkCode" ADD COLUMN "revokedAt" TIMESTAMPTZ(3);
ALTER TABLE "Notification" ADD COLUMN "channel" VARCHAR(20) NOT NULL DEFAULT 'TELEGRAM',
  ADD COLUMN "recipientVersion" INTEGER,
  ADD COLUMN "claimToken" UUID,
  ADD COLUMN "serviceDate" DATE,
  ADD COLUMN "resolvedAt" TIMESTAMPTZ(3);
ALTER TABLE "BreakfastReportSnapshot" ADD COLUMN "scheduledFor" TIMESTAMPTZ(3),
  ADD COLUMN "delayed" BOOLEAN NOT NULL DEFAULT false;
UPDATE "BreakfastReportSnapshot" SET "scheduledFor" = ("serviceDate"::timestamp + INTERVAL '4 hours') AT TIME ZONE 'Asia/Tashkent';
ALTER TABLE "BreakfastReportSnapshot" ALTER COLUMN "scheduledFor" SET NOT NULL;
CREATE TABLE "TelegramAttempt" (
  "telegramUserId" BIGINT PRIMARY KEY,
  "windowAt" TIMESTAMPTZ(3) NOT NULL,
  "attempts" INTEGER NOT NULL DEFAULT 0 CHECK ("attempts" >= 0)
);
CREATE INDEX "Notification_channel_status_due" ON "Notification" ("channel", "status", "nextAttemptAt");
CREATE UNIQUE INDEX "TelegramLinkCode_one_unused_user" ON "TelegramLinkCode"("userId") WHERE "usedAt" IS NULL AND "revokedAt" IS NULL;
