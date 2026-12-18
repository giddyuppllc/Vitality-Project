-- 009b: ONE price per sellable unit (data step; run after 009_tier_promos.sql).
--
-- The size price (product_variants.price) is the only price checkout charges.
-- products.price was a second, hand-edited number that disagreed with it
-- (BPC-157: $80 product vs $64 size). From now on every product has at least
-- one size and products.price is derived (= cheapest size priced above $0).
--
-- Idempotent: a second run changes nothing (every step is guarded).
-- Kept apart from 009 because it changes DATA; 009 is schema-only and
-- strictly additive. verify-migration.mjs runs it twice and checks the result.
-- Run: psql -v ON_ERROR_STOP=1 -f 009b_single_price_data.sql

BEGIN;

-- 1. Every product without a size gets one "Standard" size carrying its
--    current price, member price, SKU and stock. The id is derived from the
--    product id, so the step can never create two.
INSERT INTO "product_variants" ("id", "productId", "name", "sku", "price", "memberPrice", "inventory")
SELECT 'std_' || p."id", p."id", 'Standard', p."sku", p."price", p."memberPrice", p."inventory"
FROM "products" p
WHERE NOT EXISTS (SELECT 1 FROM "product_variants" v WHERE v."productId" = p."id");

-- 2. Admin-only economics (cost, market, wholesale) recorded against "the
--    product" move to that size, unless the size already has its own row.
UPDATE "product_economics" e
SET "variantKey" = v."id", "variantId" = v."id"
FROM "product_variants" v
WHERE v."id" = 'std_' || e."productId"
  AND e."variantKey" = ''
  AND NOT EXISTS (
    SELECT 1 FROM "product_economics" e2 WHERE e2."productId" = e."productId" AND e2."variantKey" = v."id"
  );

-- 3. Re-sync products.price to the cheapest size priced above $0, logging
--    each correction in the price history (audit_logs, action price.change).
INSERT INTO "audit_logs" ("id", "action", "entityType", "entityId", "metadata", "createdAt")
SELECT 'mig009b_' || p."id" || '_' || p."price" || '_' || s.minp, 'price.change', 'Product', p."id",
       json_build_object('variantId', NULL, 'field', 'price', 'from', p."price", 'to', s.minp, 'source', 'derived from sizes (009b)')::text,
       CURRENT_TIMESTAMP
FROM "products" p
JOIN (SELECT "productId", MIN("price") AS minp FROM "product_variants" WHERE "price" > 0 GROUP BY "productId") s
  ON s."productId" = p."id"
WHERE p."price" <> s.minp
ON CONFLICT ("id") DO NOTHING;

UPDATE "products" p
SET "price" = s.minp
FROM (SELECT "productId", MIN("price") AS minp FROM "product_variants" WHERE "price" > 0 GROUP BY "productId") s
WHERE s."productId" = p."id" AND p."price" <> s.minp;

COMMIT;
