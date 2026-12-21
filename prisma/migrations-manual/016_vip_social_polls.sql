-- 016: clubhouse polls on posts (docs/VIP_GAP_AUDIT.md).
--   vip_polls, vip_poll_options, vip_poll_votes (one vote per member per poll)
-- Reactions beyond "like" need no schema change (vip_reactions.kind already
-- exists). Additive only and safe to run twice: three new tables, their
-- indexes and guarded foreign keys. Apply after 015, before the deploy.

CREATE TABLE IF NOT EXISTS "vip_polls" (
    "id" TEXT NOT NULL,
    "postId" TEXT NOT NULL,
    "closesAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "vip_polls_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "vip_poll_options" (
    "id" TEXT NOT NULL,
    "pollId" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    CONSTRAINT "vip_poll_options_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "vip_poll_votes" (
    "id" TEXT NOT NULL,
    "pollId" TEXT NOT NULL,
    "optionId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "vip_poll_votes_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "vip_polls_postId_key" ON "vip_polls"("postId");
CREATE INDEX IF NOT EXISTS "vip_poll_options_pollId_sortOrder_idx" ON "vip_poll_options"("pollId", "sortOrder");
CREATE INDEX IF NOT EXISTS "vip_poll_votes_optionId_idx" ON "vip_poll_votes"("optionId");
CREATE UNIQUE INDEX IF NOT EXISTS "vip_poll_votes_pollId_userId_key" ON "vip_poll_votes"("pollId", "userId");

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'vip_polls_postId_fkey') THEN
    ALTER TABLE "vip_polls" ADD CONSTRAINT "vip_polls_postId_fkey" FOREIGN KEY ("postId") REFERENCES "vip_posts"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'vip_poll_options_pollId_fkey') THEN
    ALTER TABLE "vip_poll_options" ADD CONSTRAINT "vip_poll_options_pollId_fkey" FOREIGN KEY ("pollId") REFERENCES "vip_polls"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'vip_poll_votes_pollId_fkey') THEN
    ALTER TABLE "vip_poll_votes" ADD CONSTRAINT "vip_poll_votes_pollId_fkey" FOREIGN KEY ("pollId") REFERENCES "vip_polls"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'vip_poll_votes_optionId_fkey') THEN
    ALTER TABLE "vip_poll_votes" ADD CONSTRAINT "vip_poll_votes_optionId_fkey" FOREIGN KEY ("optionId") REFERENCES "vip_poll_options"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;
