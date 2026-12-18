-- 009: editable membership tier benefits, time-boxed promotions, and the
-- audited account-adjustment ledger (admin: /admin/membership).
-- Additive only and safe to run twice: two new enums, four new tables.
-- Nothing existing is altered, updated or dropped.
-- Apply after 008, before the deploy (psql -v ON_ERROR_STOP=1 -f).

DO $$ BEGIN
  CREATE TYPE "PromotionKind" AS ENUM ('PERCENT_OFF', 'FIXED_PRICE', 'BONUS_POINTS', 'GRANT', 'FREE_SHIPPING');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE "PromotionAudience" AS ENUM ('EVERYONE', 'MEMBERS', 'TIERS');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS "tier_benefit_overrides" (
    "tier" "MembershipTier" NOT NULL,
    "monthlyPriceCents" INTEGER,
    "permanentDiscountPct" INTEGER,
    "freePeptideCreditsPerPeriod" INTEGER,
    "freeShipping" BOOLEAN,
    "freeBacAndSyringes" BOOLEAN,
    "supplyPerks" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "updatedById" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "tier_benefit_overrides_pkey" PRIMARY KEY ("tier")
);

CREATE TABLE IF NOT EXISTS "promotions" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "kind" "PromotionKind" NOT NULL,
    "audience" "PromotionAudience" NOT NULL DEFAULT 'MEMBERS',
    "tiers" "MembershipTier"[],
    "percentOff" INTEGER,
    "pointsMultiplierPct" INTEGER,
    "grantPoints" INTEGER,
    "grantCreditCents" INTEGER,
    "grantPeptideCredits" INTEGER,
    "startsAt" TIMESTAMP(3) NOT NULL,
    "endsAt" TIMESTAMP(3) NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "priority" INTEGER NOT NULL DEFAULT 0,
    "stackable" BOOLEAN NOT NULL DEFAULT false,
    "grantedAt" TIMESTAMP(3),
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "promotions_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "promotion_items" (
    "id" TEXT NOT NULL,
    "promotionId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "variantKey" TEXT NOT NULL DEFAULT '',
    "priceCents" INTEGER NOT NULL,
    CONSTRAINT "promotion_items_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "account_adjustments" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "adminId" TEXT,
    "kind" TEXT NOT NULL,
    "amount" INTEGER NOT NULL DEFAULT 0,
    "detail" TEXT,
    "reason" TEXT NOT NULL,
    "batchKey" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "account_adjustments_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "promotions_active_endsAt_idx" ON "promotions"("active", "endsAt");
CREATE INDEX IF NOT EXISTS "promotion_items_productId_idx" ON "promotion_items"("productId");
CREATE UNIQUE INDEX IF NOT EXISTS "promotion_items_promotionId_productId_variantKey_key" ON "promotion_items"("promotionId", "productId", "variantKey");
CREATE UNIQUE INDEX IF NOT EXISTS "account_adjustments_key_key" ON "account_adjustments"("key");
CREATE INDEX IF NOT EXISTS "account_adjustments_userId_createdAt_idx" ON "account_adjustments"("userId", "createdAt");
CREATE INDEX IF NOT EXISTS "account_adjustments_batchKey_idx" ON "account_adjustments"("batchKey");

DO $$ BEGIN
  ALTER TABLE "promotion_items" ADD CONSTRAINT "promotion_items_promotionId_fkey" FOREIGN KEY ("promotionId") REFERENCES "promotions"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
