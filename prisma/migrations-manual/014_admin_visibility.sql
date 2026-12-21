-- 014: admin visibility over data the store already collects.
--
--  * affiliate_clicks.landingPath — the page an affiliate link landed on
--    (shown in the owner's click log). NULL for clicks recorded before this.
--  * indexes for the new admin lists (abandoned carts, chat transcripts,
--    affiliate click log).
--
-- Additive and idempotent: safe to run more than once.

ALTER TABLE "affiliate_clicks" ADD COLUMN IF NOT EXISTS "landingPath" TEXT;

CREATE INDEX IF NOT EXISTS "affiliate_clicks_affiliateId_createdAt_idx" ON "affiliate_clicks" ("affiliateId", "createdAt");
CREATE INDEX IF NOT EXISTS "cart_abandonments_createdAt_idx" ON "cart_abandonments" ("createdAt");
CREATE INDEX IF NOT EXISTS "chat_sessions_updatedAt_idx" ON "chat_sessions" ("updatedAt");
CREATE INDEX IF NOT EXISTS "newsletter_subscribers_createdAt_idx" ON "newsletter_subscribers" ("createdAt");
