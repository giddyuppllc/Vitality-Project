-- 005: store notifications (lib/notify).
-- Additive only and safe to run twice: new enum values, one defaulted column, one
-- new table. Nothing existing is altered, updated or dropped.
-- Apply after 004, before the deploy (psql -v ON_ERROR_STOP=1 -f).

ALTER TYPE "NotificationType" ADD VALUE IF NOT EXISTS 'PAYMENT_RECEIVED';
ALTER TYPE "NotificationType" ADD VALUE IF NOT EXISTS 'ORDER_STUCK';
ALTER TYPE "NotificationType" ADD VALUE IF NOT EXISTS 'ORDER_CANCELLED';
ALTER TYPE "NotificationType" ADD VALUE IF NOT EXISTS 'OUT_OF_STOCK';
ALTER TYPE "NotificationType" ADD VALUE IF NOT EXISTS 'WHOLESALE';
ALTER TYPE "NotificationType" ADD VALUE IF NOT EXISTS 'PAYLINK_REQUESTED';
ALTER TYPE "NotificationType" ADD VALUE IF NOT EXISTS 'AFFILIATE';
ALTER TYPE "NotificationType" ADD VALUE IF NOT EXISTS 'REVIEW_NEW';
ALTER TYPE "NotificationType" ADD VALUE IF NOT EXISTS 'MEMBERSHIP';
ALTER TYPE "NotificationType" ADD VALUE IF NOT EXISTS 'EMAIL_FAILED';

ALTER TABLE "communication_preferences" ADD COLUMN IF NOT EXISTS "emailOptOuts" TEXT[] DEFAULT ARRAY[]::TEXT[];

CREATE TABLE IF NOT EXISTS "notification_logs" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "dedupeKey" TEXT NOT NULL,
    "channel" TEXT NOT NULL DEFAULT 'EMAIL',
    "recipient" TEXT NOT NULL,
    "userId" TEXT,
    "subject" TEXT,
    "status" TEXT NOT NULL,
    "error" TEXT,
    "attempts" INTEGER NOT NULL DEFAULT 1,
    "providerId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "notification_logs_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "notification_logs_key_dedupeKey_key" ON "notification_logs"("key", "dedupeKey");
CREATE INDEX IF NOT EXISTS "notification_logs_userId_createdAt_idx" ON "notification_logs"("userId", "createdAt");
CREATE INDEX IF NOT EXISTS "notification_logs_recipient_idx" ON "notification_logs"("recipient");
CREATE INDEX IF NOT EXISTS "notification_logs_status_createdAt_idx" ON "notification_logs"("status", "createdAt");
