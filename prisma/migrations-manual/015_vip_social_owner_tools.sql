-- 015: clubhouse owner tools (docs/VIP_GAP_AUDIT.md).
--   vip_event_attendance  per-session attendance roster (join + the team's call)
--   vip_invites           "email a friend your invite link" log (address hashed)
--   vip_invite_optouts    addresses that asked for no more invites
-- Additive only and safe to run twice: three new tables, their indexes and one
-- guarded foreign key. Nothing existing is altered, updated, dropped or
-- deleted. Apply after 001–013 (and 014 if present), before the deploy
-- (psql -v ON_ERROR_STOP=1 -f).

CREATE TABLE IF NOT EXISTS "vip_event_attendance" (
    "id" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "joinedAt" TIMESTAMP(3),
    "status" TEXT,
    "markedById" TEXT,
    "markedAt" TIMESTAMP(3),
    "adjustSeq" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "vip_event_attendance_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "vip_invites" (
    "id" TEXT NOT NULL,
    "senderId" TEXT NOT NULL,
    "emailHash" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "vip_invites_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "vip_invite_optouts" (
    "emailHash" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "vip_invite_optouts_pkey" PRIMARY KEY ("emailHash")
);

CREATE INDEX IF NOT EXISTS "vip_event_attendance_userId_idx" ON "vip_event_attendance"("userId");
CREATE UNIQUE INDEX IF NOT EXISTS "vip_event_attendance_eventId_userId_key" ON "vip_event_attendance"("eventId", "userId");
CREATE INDEX IF NOT EXISTS "vip_invites_emailHash_createdAt_idx" ON "vip_invites"("emailHash", "createdAt");
CREATE INDEX IF NOT EXISTS "vip_invites_senderId_createdAt_idx" ON "vip_invites"("senderId", "createdAt");

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'vip_event_attendance_eventId_fkey') THEN
    ALTER TABLE "vip_event_attendance" ADD CONSTRAINT "vip_event_attendance_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "vip_events"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;
