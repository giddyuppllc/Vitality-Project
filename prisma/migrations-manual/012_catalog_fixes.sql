-- 012: per-size product photos and per-size shipping notes.
-- Additive only and safe to run twice: two nullable columns, one index, one
-- foreign key. Nothing existing is altered, updated or dropped. The catalogue
-- data that uses them is in 012b_catalog_data.sql (run after this file).
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f prisma/migrations-manual/012_catalog_fixes.sql

-- A photo may belong to one size (NULL = a product-level photo).
ALTER TABLE "product_images" ADD COLUMN IF NOT EXISTS "variantId" TEXT;
CREATE INDEX IF NOT EXISTS "product_images_variantId_idx" ON "product_images"("variantId");
DO $$ BEGIN
  ALTER TABLE "product_images" ADD CONSTRAINT "product_images_variantId_fkey" FOREIGN KEY ("variantId") REFERENCES "product_variants"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- Optional admin-edited shipping note per size (replaces hard-coded banners).
ALTER TABLE "product_variants" ADD COLUMN IF NOT EXISTS "shipNote" TEXT;
