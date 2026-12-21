-- 016: clubhouse social features (docs/VIP_GAP_AUDIT.md).
--   vip_polls, vip_poll_options, vip_poll_votes  polls on posts
--   vip_space_members                           join / leave / private spaces / moderators
--   vip_post_edits                              edit history
--   vip_link_previews                           cached link previews
--   new nullable / defaulted columns: vip_spaces.visibility,
--   vip_profiles.lastActiveAt + hideActivity, vip_posts.scheduledAt,
--   vip_conversation_participants.typingAt
-- Reactions beyond "like" need no schema change (vip_reactions.kind already
-- exists). Additive only and safe to run twice. Apply after 015, before the
-- deploy (psql -v ON_ERROR_STOP=1 -f).

ALTER TABLE "vip_spaces" ADD COLUMN IF NOT EXISTS "visibility" TEXT;
ALTER TABLE "vip_profiles" ADD COLUMN IF NOT EXISTS "lastActiveAt" TIMESTAMP(3);
ALTER TABLE "vip_profiles" ADD COLUMN IF NOT EXISTS "hideActivity" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "vip_posts" ADD COLUMN IF NOT EXISTS "scheduledAt" TIMESTAMP(3);
ALTER TABLE "vip_conversation_participants" ADD COLUMN IF NOT EXISTS "typingAt" TIMESTAMP(3);

CREATE TABLE IF NOT EXISTS "vip_space_members" (
    "id" TEXT NOT NULL,
    "spaceId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "role" TEXT NOT NULL DEFAULT 'MEMBER',
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "vip_space_members_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "vip_post_edits" (
    "id" TEXT NOT NULL,
    "postId" TEXT NOT NULL,
    "editorId" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "vip_post_edits_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "vip_link_previews" (
    "id" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "title" TEXT,
    "description" TEXT,
    "siteName" TEXT,
    "fetchedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "vip_link_previews_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "vip_space_members_userId_idx" ON "vip_space_members"("userId");
CREATE INDEX IF NOT EXISTS "vip_space_members_spaceId_status_idx" ON "vip_space_members"("spaceId", "status");
CREATE UNIQUE INDEX IF NOT EXISTS "vip_space_members_spaceId_userId_key" ON "vip_space_members"("spaceId", "userId");
CREATE INDEX IF NOT EXISTS "vip_post_edits_postId_createdAt_idx" ON "vip_post_edits"("postId", "createdAt");
CREATE UNIQUE INDEX IF NOT EXISTS "vip_link_previews_url_key" ON "vip_link_previews"("url");

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'vip_space_members_spaceId_fkey') THEN
    ALTER TABLE "vip_space_members" ADD CONSTRAINT "vip_space_members_spaceId_fkey" FOREIGN KEY ("spaceId") REFERENCES "vip_spaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'vip_post_edits_postId_fkey') THEN
    ALTER TABLE "vip_post_edits" ADD CONSTRAINT "vip_post_edits_postId_fkey" FOREIGN KEY ("postId") REFERENCES "vip_posts"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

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
