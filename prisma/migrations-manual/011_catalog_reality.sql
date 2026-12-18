-- 011: the store sells what the supplier actually stocks, with the new vial photos.
-- DATA change (like 003), not a schema change; safe to run twice.
-- Approved by James 2026-12-17 ("match product to reality", "use the new photos",
-- swabs / syringes / BAC water move to the VIP clubhouse).

BEGIN;

-- Strengths the supplier does not stock -> the ones it does (prices provisional, per-mg scaled).
UPDATE product_variants SET name = '10 mg', sku = 'VP-EPIT-10MG', price = 3500
 WHERE sku = 'VP-EPIT-20MG';
UPDATE product_variants SET name = '100 mg', sku = 'VP-GHKCU-100MG', price = 8800
 WHERE sku = 'VP-GHKCU-200MG';
UPDATE product_variants v SET name = '1500 mg', sku = 'VP-GLUT-1500MG', price = 6300
  FROM products p WHERE p.id = v."productId" AND p.slug = 'glutathione' AND v.name IN ('1000mg', '1000 mg');
UPDATE product_variants v SET name = '5 mg', sku = 'VP-DSIP-5MG', price = 3600
  FROM products p WHERE p.id = v."productId" AND p.slug = 'dsip' AND v.name IN ('5mg', '5 mg') AND v.price = 0;
-- Pinealon 20 mg is not stocked; never ordered.
DELETE FROM product_variants v
 WHERE v.sku = 'VP-PINE-20MG'
   AND NOT EXISTS (SELECT 1 FROM order_items oi WHERE oi."variantId" = v.id);

-- Base price follows the lowest size.
UPDATE products p SET price = sub.min_price
  FROM (SELECT "productId", min(price) AS min_price FROM product_variants WHERE price > 0 GROUP BY "productId") sub
 WHERE sub."productId" = p.id AND p.slug IN ('epithalon', 'ghk-cu', 'glutathione', 'dsip', 'pinealon');

-- Supplies leave the store (members find them in the VIP clubhouse; Plus/Premium freebies still ship).
UPDATE products SET status = 'ARCHIVED'
 WHERE slug IN ('alcohol-swabs', 'insulin-syringes', 'bacteriostatic-water') AND status = 'ACTIVE';

-- New vial photos: one per peptide product, first in the gallery; old wrong-strength shots removed.
DELETE FROM product_images WHERE url IN (
  '/images/products/bpc-157-5mg.png', '/images/products/cjc-1295-no-dac-2mg.png', '/images/products/ghk-cu-50mg.png',
  '/images/products/ipamorelin-2mg.png', '/images/products/selank-5mg.png', '/images/products/tb-500-5mg.png');
INSERT INTO product_images (id, "productId", url, alt, position)
SELECT 'vpimg_' || p.slug, p.id, '/images/products/vp-' || m.file || '.webp', p.name || ' ' || m.label || ' research vial', 0
  FROM (VALUES
    ('bpc-157', 'bpc-157-10mg', '10 mg'), ('cjc-1295-no-dac', 'cjc-1295-no-dac-5mg', '5 mg'),
    ('cjc-1295-ipamorelin', 'cjc-1295-ipamorelin-55mg', '5 / 5 mg'), ('dsip', 'dsip-5mg', '5 mg'),
    ('epithalon', 'epithalon-10mg', '10 mg'), ('ghk-cu', 'ghk-cu-100mg', '100 mg'),
    ('glutathione', 'glutathione-1500mg', '1500 mg'), ('ipamorelin', 'ipamorelin-5mg', '5 mg'),
    ('kpv', 'kpv-10mg', '10 mg'), ('mots-c', 'mots-c-10mg', '10 mg'), ('nad-plus', 'nad-plus-1000mg', '1000 mg'),
    ('pt-141', 'pt-141-10mg', '10 mg'), ('pinealon', 'pinealon-10mg', '10 mg'), ('retatrutide', 'retatrutide-20mg', '20 mg'),
    ('ss-31', 'ss-31-10mg', '10 mg'), ('selank', 'selank-10mg', '10 mg'), ('semax', 'semax-10mg', '10 mg'),
    ('tb-500', 'tb-500-10mg', '10 mg'), ('tesamorelin', 'tesamorelin-10mg', '10 mg')
  ) AS m(slug, file, label)
  JOIN products p ON p.slug = m.slug
ON CONFLICT (id) DO UPDATE SET url = EXCLUDED.url, alt = EXCLUDED.alt, position = 0;

COMMIT;
