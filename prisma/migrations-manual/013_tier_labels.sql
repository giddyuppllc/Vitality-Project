-- 013: admin-editable membership tier display names.
--
-- The tier keys (CLUB / PLUS / PREMIUM) never change; these columns hold the
-- names and taglines customers see, edited at /admin/membership. NULL means
-- "use the default" (TIER_BENEFITS in src/lib/membership-tiers.ts), so the
-- current names stay until the owner changes them.
--
-- Additive and idempotent: safe to run more than once.

ALTER TABLE "tier_benefit_overrides" ADD COLUMN IF NOT EXISTS "label" TEXT;
ALTER TABLE "tier_benefit_overrides" ADD COLUMN IF NOT EXISTS "tagline" TEXT;
