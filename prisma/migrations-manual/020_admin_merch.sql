-- 020: owner merchandising controls (admin: /admin/stacks, /admin/discounts,
-- /admin/membership).
--
--   stacks / stack_components   curated stacks & bundles, edited in admin
--                               (were hard-coded in src/lib/stacks.ts)
--   discount_codes.startsAt     a code can be scheduled to start later
--   coupon_rules.membershipTiers  a code limited to members of given tiers
--   promotions.bannerText       storefront banner while a promo is live
--   tier_benefit_overrides.perks  the perks list on the membership page
--   memberships.nextMonthlyPriceCents / nextPriceSetAt
--                               a new rate billed from the next renewal on
--
-- Additive and idempotent: new enum, two new tables, nullable/defaulted
-- columns. Nothing existing is altered, updated or dropped. Safe to run twice.
-- Apply before the deploy (psql -v ON_ERROR_STOP=1 -f). If it is not run, the
-- deploy's `prisma db push` creates the same objects and the app copies the
-- five original stacks in on first use (lib/stacks.ts ensureStacksBootstrapped).

DO $$ BEGIN
  CREATE TYPE "StackPricing" AS ENUM ('VOLUME', 'PERCENT', 'FIXED');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

ALTER TABLE "discount_codes" ADD COLUMN IF NOT EXISTS "startsAt" TIMESTAMP(3);
ALTER TABLE "coupon_rules" ADD COLUMN IF NOT EXISTS "membershipTiers" "MembershipTier"[] DEFAULT ARRAY[]::"MembershipTier"[];
ALTER TABLE "memberships" ADD COLUMN IF NOT EXISTS "nextMonthlyPriceCents" INTEGER;
ALTER TABLE "memberships" ADD COLUMN IF NOT EXISTS "nextPriceSetAt" TIMESTAMP(3);
ALTER TABLE "promotions" ADD COLUMN IF NOT EXISTS "bannerText" TEXT;
ALTER TABLE "tier_benefit_overrides" ADD COLUMN IF NOT EXISTS "perks" TEXT;

CREATE TABLE IF NOT EXISTS "stacks" (
    "id" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "shortDesc" TEXT NOT NULL DEFAULT '',
    "description" TEXT NOT NULL DEFAULT '',
    "imageUrl" TEXT,
    "accentClass" TEXT,
    "pricing" "StackPricing" NOT NULL DEFAULT 'VOLUME',
    "discountPct" INTEGER,
    "setPriceCents" INTEGER,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "seoTitle" TEXT,
    "seoDescription" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "stacks_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "stack_components" (
    "id" TEXT NOT NULL,
    "stackId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "variantId" TEXT,
    "lockSize" BOOLEAN NOT NULL DEFAULT false,
    "quantity" INTEGER NOT NULL DEFAULT 1,
    "blurb" TEXT,
    "position" INTEGER NOT NULL DEFAULT 0,
    CONSTRAINT "stack_components_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "stacks_slug_key" ON "stacks"("slug");
CREATE INDEX IF NOT EXISTS "stacks_active_sortOrder_idx" ON "stacks"("active", "sortOrder");
CREATE INDEX IF NOT EXISTS "stack_components_productId_idx" ON "stack_components"("productId");
CREATE INDEX IF NOT EXISTS "stack_components_variantId_idx" ON "stack_components"("variantId");
CREATE UNIQUE INDEX IF NOT EXISTS "stack_components_stackId_productId_key" ON "stack_components"("stackId", "productId");

DO $$ BEGIN
  ALTER TABLE "stack_components" ADD CONSTRAINT "stack_components_stackId_fkey" FOREIGN KEY ("stackId") REFERENCES "stacks"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "stack_components" ADD CONSTRAINT "stack_components_productId_fkey" FOREIGN KEY ("productId") REFERENCES "products"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "stack_components" ADD CONSTRAINT "stack_components_variantId_fkey" FOREIGN KEY ("variantId") REFERENCES "product_variants"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- The five stacks that were hard-coded in src/lib/stacks.ts, copied in ONCE.
-- Guarded by the site_settings flag "stacks.bootstrapped" (the app sets the
-- same flag when it copies them itself), so a stack the owner later deletes
-- is never brought back by running this file again. A component whose
-- product is not in the catalogue is skipped; the stack page hides any stack
-- with fewer than two sellable components, exactly as before.
DO $$ BEGIN
IF NOT EXISTS (SELECT 1 FROM "site_settings" WHERE "key" = 'stacks.bootstrapped') THEN
INSERT INTO "stacks" ("id", "slug", "name", "shortDesc", "description", "accentClass", "pricing", "active", "sortOrder", "updatedAt")
VALUES ('stack_recovery', 'recovery', 'Recovery Stack', 'Tissue repair + soft-tissue mobility, side-by-side.', 'BPC-157 and TB-500 are the two most-studied recovery research peptides. Used together, they pair complementary repair pathways — angiogenesis and gut/tendon biology from BPC, muscle fiber and inflammatory modulation from TB-500. Pick the strength of each that fits your protocol.', 'from-emerald-500/20 to-teal-500/10', 'VOLUME', true, 0, now())
ON CONFLICT DO NOTHING;
INSERT INTO "stack_components" ("id", "stackId", "productId", "variantId", "lockSize", "quantity", "blurb", "position")
SELECT 'stackc_recovery_bpc-157', s."id", p."id", NULL, false, 1, 'Body Protective Compound — 15-aa peptide for tissue repair pathways', 0
FROM "stacks" s JOIN "products" p ON p."slug" = 'bpc-157'
WHERE s."id" = 'stack_recovery'
ON CONFLICT DO NOTHING;
INSERT INTO "stack_components" ("id", "stackId", "productId", "variantId", "lockSize", "quantity", "blurb", "position")
SELECT 'stackc_recovery_tb-500', s."id", p."id", NULL, false, 1, 'Synthetic Thymosin β4 — muscle fiber + soft tissue research', 1
FROM "stacks" s JOIN "products" p ON p."slug" = 'tb-500'
WHERE s."id" = 'stack_recovery'
ON CONFLICT DO NOTHING;
INSERT INTO "stacks" ("id", "slug", "name", "shortDesc", "description", "accentClass", "pricing", "active", "sortOrder", "updatedAt")
VALUES ('stack_longevity', 'longevity', 'Longevity Stack', 'Mitochondria + telomere + cellular cleanup.', 'Three complementary longevity research pillars in one stack. NAD+ for mitochondrial function and DNA repair, MOTS-c for metabolic homeostasis, Epithalon for telomerase activation and circadian regulation. Pick a dose for each.', 'from-violet-500/20 to-fuchsia-500/10', 'VOLUME', true, 10, now())
ON CONFLICT DO NOTHING;
INSERT INTO "stack_components" ("id", "stackId", "productId", "variantId", "lockSize", "quantity", "blurb", "position")
SELECT 'stackc_longevity_nad-plus', s."id", p."id", (SELECT v."id" FROM "product_variants" v WHERE v."productId" = p."id" AND v."name" = '500 mg' ORDER BY v."id" LIMIT 1), false, 1, 'Coenzyme central to mitochondrial function and DNA repair', 0
FROM "stacks" s JOIN "products" p ON p."slug" = 'nad-plus'
WHERE s."id" = 'stack_longevity'
ON CONFLICT DO NOTHING;
INSERT INTO "stack_components" ("id", "stackId", "productId", "variantId", "lockSize", "quantity", "blurb", "position")
SELECT 'stackc_longevity_mots-c', s."id", p."id", NULL, false, 1, 'Mitochondrial-derived peptide — metabolic homeostasis', 1
FROM "stacks" s JOIN "products" p ON p."slug" = 'mots-c'
WHERE s."id" = 'stack_longevity'
ON CONFLICT DO NOTHING;
INSERT INTO "stack_components" ("id", "stackId", "productId", "variantId", "lockSize", "quantity", "blurb", "position")
SELECT 'stackc_longevity_epithalon', s."id", p."id", NULL, false, 1, 'Tetrapeptide bioregulator — telomerase research', 2
FROM "stacks" s JOIN "products" p ON p."slug" = 'epithalon'
WHERE s."id" = 'stack_longevity'
ON CONFLICT DO NOTHING;
INSERT INTO "stacks" ("id", "slug", "name", "shortDesc", "description", "accentClass", "pricing", "active", "sortOrder", "updatedAt")
VALUES ('stack_gh-pulse', 'gh-pulse', 'GH Pulse Stack', 'Synergistic growth-hormone secretagogue research.', 'CJC-1295 (no DAC) and Ipamorelin combine to drive a clean, pulsatile GH release without cortisol or prolactin elevation. The two most popular GH research peptides paired at supplier-confirmed strengths.', 'from-sky-500/20 to-cyan-500/10', 'VOLUME', true, 20, now())
ON CONFLICT DO NOTHING;
INSERT INTO "stack_components" ("id", "stackId", "productId", "variantId", "lockSize", "quantity", "blurb", "position")
SELECT 'stackc_gh-pulse_cjc-1295-no-dac', s."id", p."id", NULL, false, 1, 'Modified GRF(1-29) — short half-life GHRH', 0
FROM "stacks" s JOIN "products" p ON p."slug" = 'cjc-1295-no-dac'
WHERE s."id" = 'stack_gh-pulse'
ON CONFLICT DO NOTHING;
INSERT INTO "stack_components" ("id", "stackId", "productId", "variantId", "lockSize", "quantity", "blurb", "position")
SELECT 'stackc_gh-pulse_ipamorelin', s."id", p."id", NULL, false, 1, 'Pentapeptide GH secretagogue — clean pulse', 1
FROM "stacks" s JOIN "products" p ON p."slug" = 'ipamorelin'
WHERE s."id" = 'stack_gh-pulse'
ON CONFLICT DO NOTHING;
INSERT INTO "stacks" ("id", "slug", "name", "shortDesc", "description", "accentClass", "pricing", "active", "sortOrder", "updatedAt")
VALUES ('stack_weight-management', 'weight-management', 'Weight Management Stack', 'Next-gen GLP-1 + fatty acid transport support.', 'Retatrutide is a triple-receptor agonist (GLP-1 / GIP / Glucagon) — the next-generation peptide that has eclipsed Semaglutide and Tirzepatide in early metabolic research. Paired with L-Carnitine to support fatty-acid β-oxidation pathways.', 'from-amber-500/20 to-orange-500/10', 'VOLUME', true, 30, now())
ON CONFLICT DO NOTHING;
INSERT INTO "stack_components" ("id", "stackId", "productId", "variantId", "lockSize", "quantity", "blurb", "position")
SELECT 'stackc_weight-management_retatrutide', s."id", p."id", (SELECT v."id" FROM "product_variants" v WHERE v."productId" = p."id" AND v."name" = '10 mg' ORDER BY v."id" LIMIT 1), false, 1, 'Triple agonist GLP-1/GIP/Glucagon — body composition research', 0
FROM "stacks" s JOIN "products" p ON p."slug" = 'retatrutide'
WHERE s."id" = 'stack_weight-management'
ON CONFLICT DO NOTHING;
INSERT INTO "stack_components" ("id", "stackId", "productId", "variantId", "lockSize", "quantity", "blurb", "position")
SELECT 'stackc_weight-management_l-carnitine', s."id", p."id", NULL, false, 1, 'Fatty acid transport — β-oxidation research', 1
FROM "stacks" s JOIN "products" p ON p."slug" = 'l-carnitine'
WHERE s."id" = 'stack_weight-management'
ON CONFLICT DO NOTHING;
INSERT INTO "stacks" ("id", "slug", "name", "shortDesc", "description", "accentClass", "pricing", "active", "sortOrder", "updatedAt")
VALUES ('stack_skin-renewal', 'skin-renewal', 'Skin Renewal Stack', 'Injectable + topical copper peptide + EGF serum.', 'Three-vector approach to skin matrix research — systemic GHK-Cu injectable plus a topical GHK-Cu serum and an EGF serum for surface application. Pick a strength for the injectable.', 'from-rose-500/20 to-pink-500/10', 'VOLUME', true, 40, now())
ON CONFLICT DO NOTHING;
INSERT INTO "stack_components" ("id", "stackId", "productId", "variantId", "lockSize", "quantity", "blurb", "position")
SELECT 'stackc_skin-renewal_ghk-cu', s."id", p."id", (SELECT v."id" FROM "product_variants" v WHERE v."productId" = p."id" AND v."name" = '200 mg' ORDER BY v."id" LIMIT 1), false, 1, 'Copper tripeptide — collagen + skin matrix research', 0
FROM "stacks" s JOIN "products" p ON p."slug" = 'ghk-cu'
WHERE s."id" = 'stack_skin-renewal'
ON CONFLICT DO NOTHING;
INSERT INTO "stack_components" ("id", "stackId", "productId", "variantId", "lockSize", "quantity", "blurb", "position")
SELECT 'stackc_skin-renewal_ghk-cu-serum', s."id", p."id", NULL, false, 1, 'Topical GHK-Cu — direct surface application', 1
FROM "stacks" s JOIN "products" p ON p."slug" = 'ghk-cu-serum'
WHERE s."id" = 'stack_skin-renewal'
ON CONFLICT DO NOTHING;
INSERT INTO "stack_components" ("id", "stackId", "productId", "variantId", "lockSize", "quantity", "blurb", "position")
SELECT 'stackc_skin-renewal_egf-serum', s."id", p."id", NULL, false, 1, 'Epidermal growth factor topical — skin renewal', 2
FROM "stacks" s JOIN "products" p ON p."slug" = 'egf-serum'
WHERE s."id" = 'stack_skin-renewal'
ON CONFLICT DO NOTHING;
INSERT INTO "site_settings" ("key", "value", "updatedAt") VALUES ('stacks.bootstrapped', 'sql-020', now())
ON CONFLICT DO NOTHING;
END IF;
END $$;
