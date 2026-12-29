-- 021: clubhouse gaps (docs/VIP_GAP_AUDIT.md, "December 2026 pass").
--   vip_spaces.minTier            level-gated spaces (null = every level)
--   vip_events.questionsEnabled   questions ahead of a live session (null = by type)
--   vip_event_questions           those questions
--   vip_team_threads, vip_team_messages   Team line (direct line to the team)
-- Additive only and safe to run twice. Apply before the deploy
-- (psql -v ON_ERROR_STOP=1 -f). 018–020 belong to other branches; 021 does
-- not depend on them.

ALTER TABLE "vip_spaces" ADD COLUMN IF NOT EXISTS "minTier" "MembershipTier";
ALTER TABLE "vip_events" ADD COLUMN IF NOT EXISTS "questionsEnabled" BOOLEAN;

CREATE TABLE IF NOT EXISTS "vip_event_questions" (
    "id" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "tier" "MembershipTier" NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "answeredAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "vip_event_questions_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "vip_team_threads" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "lastFrom" TEXT NOT NULL DEFAULT 'MEMBER',
    "lastMessageAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "memberReadAt" TIMESTAMP(3),
    "teamReadAt" TIMESTAMP(3),
    "closedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "vip_team_threads_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "vip_team_messages" (
    "id" TEXT NOT NULL,
    "threadId" TEXT NOT NULL,
    "authorId" TEXT NOT NULL,
    "fromTeam" BOOLEAN NOT NULL DEFAULT false,
    "body" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "vip_team_messages_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "vip_event_questions_eventId_status_idx" ON "vip_event_questions"("eventId", "status");
CREATE INDEX IF NOT EXISTS "vip_event_questions_userId_idx" ON "vip_event_questions"("userId");
CREATE INDEX IF NOT EXISTS "vip_team_threads_userId_lastMessageAt_idx" ON "vip_team_threads"("userId", "lastMessageAt");
CREATE INDEX IF NOT EXISTS "vip_team_threads_status_lastMessageAt_idx" ON "vip_team_threads"("status", "lastMessageAt");
CREATE INDEX IF NOT EXISTS "vip_team_messages_threadId_createdAt_idx" ON "vip_team_messages"("threadId", "createdAt");

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'vip_event_questions_eventId_fkey') THEN
    ALTER TABLE "vip_event_questions" ADD CONSTRAINT "vip_event_questions_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "vip_events"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'vip_team_messages_threadId_fkey') THEN
    ALTER TABLE "vip_team_messages" ADD CONSTRAINT "vip_team_messages_threadId_fkey" FOREIGN KEY ("threadId") REFERENCES "vip_team_threads"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;
