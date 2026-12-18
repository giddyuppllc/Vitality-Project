-- 007: clubhouse social safety (docs/VIP_SOCIAL.md).
-- Additive only and safe to run twice: nullable/defaulted columns on existing
-- vip_* tables, two new tables, their indexes. Nothing existing is altered,
-- updated, dropped or deleted. Apply after 001, 002 and 004, before the
-- deploy (psql -v ON_ERROR_STOP=1 -f).

ALTER TABLE "vip_profiles" ADD COLUMN IF NOT EXISTS "suspendedUntil" TIMESTAMP(3);
ALTER TABLE "vip_profiles" ADD COLUMN IF NOT EXISTS "bannedAt" TIMESTAMP(3);
ALTER TABLE "vip_profiles" ADD COLUMN IF NOT EXISTS "deactivatedAt" TIMESTAMP(3);
ALTER TABLE "vip_profiles" ADD COLUMN IF NOT EXISTS "notifyOff" TEXT[] DEFAULT ARRAY[]::TEXT[];

ALTER TABLE "vip_comments" ADD COLUMN IF NOT EXISTS "deletedAt" TIMESTAMP(3);

ALTER TABLE "vip_reports" ADD COLUMN IF NOT EXISTS "reportedUserId" TEXT;
ALTER TABLE "vip_reports" ADD COLUMN IF NOT EXISTS "category" TEXT;
ALTER TABLE "vip_reports" ADD COLUMN IF NOT EXISTS "source" TEXT;

CREATE TABLE IF NOT EXISTS "vip_mutes" (
    "id" TEXT NOT NULL,
    "muterId" TEXT NOT NULL,
    "mutedId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "vip_mutes_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "vip_moderation_actions" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "actorId" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "reason" TEXT,
    "note" TEXT,
    "postId" TEXT,
    "commentId" TEXT,
    "reportId" TEXT,
    "excerpt" TEXT,
    "expiresAt" TIMESTAMP(3),
    "appealText" TEXT,
    "appealedAt" TIMESTAMP(3),
    "appealStatus" TEXT,
    "appealResponse" TEXT,
    "appealResolvedAt" TIMESTAMP(3),
    "appealResolvedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "vip_moderation_actions_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "vip_mutes_mutedId_idx" ON "vip_mutes"("mutedId");
CREATE UNIQUE INDEX IF NOT EXISTS "vip_mutes_muterId_mutedId_key" ON "vip_mutes"("muterId", "mutedId");
CREATE INDEX IF NOT EXISTS "vip_moderation_actions_userId_createdAt_idx" ON "vip_moderation_actions"("userId", "createdAt");
CREATE INDEX IF NOT EXISTS "vip_moderation_actions_appealStatus_appealedAt_idx" ON "vip_moderation_actions"("appealStatus", "appealedAt");
CREATE INDEX IF NOT EXISTS "vip_reports_reportedUserId_idx" ON "vip_reports"("reportedUserId");
