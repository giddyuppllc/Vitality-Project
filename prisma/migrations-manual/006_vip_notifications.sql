-- 006: clubhouse notification system (docs/NOTIFICATIONS_VIP.md).
-- Additive only and safe to run twice: defaulted boolean columns on
-- vip_profiles, three nullable columns on vip_notifications, two new tables
-- and their indexes. Nothing existing is altered, updated or dropped.
-- Apply after 001, 002 and 004, before the deploy (psql -v ON_ERROR_STOP=1 -f).

ALTER TABLE "vip_profiles" ADD COLUMN IF NOT EXISTS "emailLearning" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "vip_profiles" ADD COLUMN IF NOT EXISTS "emailFitness" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "vip_profiles" ADD COLUMN IF NOT EXISTS "emailWeekly" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "vip_profiles" ADD COLUMN IF NOT EXISTS "emailTips" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "vip_profiles" ADD COLUMN IF NOT EXISTS "emailStaff" BOOLEAN NOT NULL DEFAULT true;

ALTER TABLE "vip_notifications" ADD COLUMN IF NOT EXISTS "title" TEXT;
ALTER TABLE "vip_notifications" ADD COLUMN IF NOT EXISTS "body" TEXT;
ALTER TABLE "vip_notifications" ADD COLUMN IF NOT EXISTS "href" TEXT;

CREATE TABLE IF NOT EXISTS "vip_notification_deliveries" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "channel" TEXT NOT NULL,
    "userId" TEXT,
    "status" TEXT NOT NULL,
    "detail" TEXT,
    "subject" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "vip_notification_deliveries_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "vip_notification_deliveries_key_key" ON "vip_notification_deliveries"("key");
CREATE INDEX IF NOT EXISTS "vip_notification_deliveries_type_createdAt_idx" ON "vip_notification_deliveries"("type", "createdAt");
CREATE INDEX IF NOT EXISTS "vip_notification_deliveries_status_createdAt_idx" ON "vip_notification_deliveries"("status", "createdAt");
CREATE INDEX IF NOT EXISTS "vip_notification_deliveries_userId_createdAt_idx" ON "vip_notification_deliveries"("userId", "createdAt");

CREATE TABLE IF NOT EXISTS "vip_member_states" (
    "userId" TEXT NOT NULL,
    "tier" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "renewsAt" TIMESTAMP(3),
    "email" TEXT,
    "passwordPrint" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "vip_member_states_pkey" PRIMARY KEY ("userId")
);
