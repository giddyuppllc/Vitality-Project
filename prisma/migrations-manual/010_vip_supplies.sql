-- 010: clubhouse Supplies (vip/supplies).
-- Additive only and safe to run twice: one new table, one index, and the
-- owner's starting list (Kevin's Amazon affiliate links, 2026-12-17).
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f prisma/migrations-manual/010_vip_supplies.sql
--
-- Run it BEFORE (or after) the deploy: the deploy's `prisma db push` also
-- creates the table, but only this file loads the starting list.
--
-- The starting rows use fixed ids and ON CONFLICT DO NOTHING, so a second run
-- never duplicates or overwrites them; an admin's later edits (/admin/vip/supplies)
-- are kept. A row an admin DELETES would come back if this file were run
-- again, so the admin page offers "Hide" for taking an item down.
-- The alcohol prep pads and the bacteriostatic water have no link yet
-- (affiliateUrl NULL): the card shows "Link coming soon" until the admin
-- pastes one. These supplies move off the .global store to the clubhouse.

CREATE TABLE IF NOT EXISTS "vip_supplies" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "affiliateUrl" TEXT,
    "imageUrl" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "vip_supplies_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "vip_supplies_active_category_sortOrder_idx" ON "vip_supplies"("active", "category", "sortOrder");

INSERT INTO "vip_supplies" ("id", "name", "category", "description", "affiliateUrl", "imageUrl", "active", "sortOrder", "createdAt", "updatedAt")
VALUES
  (
    'vsup_brandzig_30g_1cc',
    'Brandzig Insulin Syringes 30G 1cc 1/2" 100-Pack',
    'DISPENSING',
    'Individually sealed, sterile, single-use 1 mL graduated syringes with a 30G, 1/2" needle. A box of 100 for precise measuring and transfer of liquids at the bench.',
    'https://link.amazon/B04vrjtAR',
    NULL,
    true,
    10,
    CURRENT_TIMESTAMP,
    CURRENT_TIMESTAMP
  ),
  (
    'vsup_onecare_31g_1ml',
    'ONE-CARE Syringes 1 ml/cc, 31G x 5/16" (8mm), 100pcs/box',
    'DISPENSING',
    'Lab-precision 1 mL syringes with a fine 31G, 8 mm needle. Sterile, individually packaged and single-use, for accurate small-volume transfers.',
    'https://link.amazon/B01uE2YIH',
    NULL,
    true,
    20,
    CURRENT_TIMESTAMP,
    CURRENT_TIMESTAMP
  ),
  (
    'vsup_sharps_container',
    'Disposable Sharps Container',
    'SHARPS',
    'A puncture-resistant, lidded container for used needles and other sharps. Fill it only to the line, close it for good, then dispose of it the way your local rules require.',
    'https://link.amazon/B0eEwukXr',
    NULL,
    true,
    10,
    CURRENT_TIMESTAMP,
    CURRENT_TIMESTAMP
  ),
  (
    'vsup_medpride_alcohol_pads',
    'MED PRIDE Sterile Alcohol Prep Pads, 70% Isopropyl, Medium 2-Ply, 200 Count',
    'SURFACE_PREP',
    'Individually wrapped 70% isopropyl alcohol pads for wiping down container stoppers, tools and work surfaces before handling research materials.',
    NULL,
    NULL,
    true,
    10,
    CURRENT_TIMESTAMP,
    CURRENT_TIMESTAMP
  ),
  (
    'vsup_bacteriostatic_water_10ml',
    'Bacteriostatic Water (0.9% benzyl alcohol), 10 ml',
    'DILUENTS',
    'Sterile water preserved with 0.9% benzyl alcohol, in a 10 mL sealed multi-draw container. A standard laboratory diluent for preparing research materials at the bench.',
    NULL,
    NULL,
    true,
    10,
    CURRENT_TIMESTAMP,
    CURRENT_TIMESTAMP
  )
ON CONFLICT ("id") DO NOTHING;
