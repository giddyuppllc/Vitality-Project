-- 012b: catalogue data that uses 012 (per-size photos). DATA change (like
-- 003 / 011), not a schema change; run AFTER 012_catalog_fixes.sql. Safe to
-- run twice: fixed ids + ON CONFLICT, and every UPDATE only touches rows
-- still holding the old value.
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f prisma/migrations-manual/012b_catalog_data.sql

BEGIN;

-- 1. Size photos. The product-level photo (variantId NULL) stays as 011 set
--    it; these show when that size is picked, and the card shows the
--    cheapest size's photo. Pinealon keeps its single product photo.
INSERT INTO product_images (id, "productId", "variantId", url, alt, position)
SELECT 'vpimg_' || p.slug || '_' || m.tag, p.id, v.id,
       '/images/products/vp-' || m.file || '.webp', p.name || ' ' || v.name || ' research vial',
       m.pos
  FROM (VALUES
    ('retatrutide', '10 mg', 'retatrutide-10mg', '10mg', 1),
    ('retatrutide', '20 mg', 'retatrutide-20mg', '20mg', 2),
    ('mots-c',      '10 mg', 'mots-c-10mg',      '10mg', 1),
    ('mots-c',      '40 mg', 'mots-c-40mg',      '40mg', 2)
  ) AS m(slug, size, file, tag, pos)
  JOIN products p ON p.slug = m.slug
  JOIN product_variants v ON v."productId" = p.id AND replace(lower(v.name), ' ', '') = replace(lower(m.size), ' ', '')
ON CONFLICT (id) DO UPDATE SET "variantId" = EXCLUDED."variantId", url = EXCLUDED.url, alt = EXCLUDED.alt;

-- 2. The Reconstitution Kit leaves the store like the other supplies (011):
--    members find supplies in the VIP clubhouse Supplies section. Its copy is
--    corrected in case it is ever restored ("Alchohol"; 10 vs 100 pads).
UPDATE products SET status = 'ARCHIVED', "updatedAt" = now()
 WHERE slug = 'reconstitution-kit' AND status = 'ACTIVE';
UPDATE products
   SET description = E'10 syringes\n10 ml bacteriostatic water\n10 alcohol pads',
       "shortDesc" = '10 syringes · 10 ml bacteriostatic water · 10 alcohol pads',
       "updatedAt" = now()
 WHERE slug = 'reconstitution-kit' AND (description LIKE '%Alchohol%' OR "shortDesc" LIKE '%Alchohol%');

-- 3. Stale compare-at ("was") prices. Cleared where the "was" price is not
--    above the price, on products whose sizes changed in 011 (the "was" no
--    longer describes any size), and on Retatrutide ($300 against an $88
--    size). Each clear is written to the price history like an admin edit.
WITH stale AS (
  SELECT id, "comparePrice" AS was
    FROM products
   WHERE "comparePrice" IS NOT NULL
     AND ("comparePrice" <= price
          OR slug IN ('retatrutide', 'epithalon', 'ghk-cu', 'glutathione', 'dsip', 'pinealon'))
   FOR UPDATE
), cleared AS (
  UPDATE products p SET "comparePrice" = NULL, "updatedAt" = now()
    FROM stale WHERE p.id = stale.id
  RETURNING p.id
)
INSERT INTO audit_logs (id, action, "entityType", "entityId", metadata, "createdAt")
SELECT 'al012b_cmp_' || stale.id, 'price.change', 'Product', stale.id,
       json_build_object('variantId', NULL, 'field', 'comparePrice', 'from', stale.was, 'to', NULL,
                         'source', '012b_catalog_data.sql')::text,
       now()
  FROM stale JOIN cleared ON cleared.id = stale.id
ON CONFLICT (id) DO NOTHING;

COMMIT;
