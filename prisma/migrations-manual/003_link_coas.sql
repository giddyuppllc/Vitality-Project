-- Data only. Files existing certificates under the product they belong to.
-- Idempotent: each row changes only while it still holds the old value.
UPDATE certificates_of_analysis
   SET "productSlug" = 'cjc-1295-ipamorelin', "productName" = 'CJC-1295 + Ipamorelin', "variant" = '5mg + 5mg'
 WHERE "lotNumber" IN ('33267', '33268') AND "testingLab" = 'Chromate Analytical'
   AND "productSlug" = 'cjc-1295-no-dac' AND "variant" = '5mg + Ipamorelin 5mg';
UPDATE certificates_of_analysis
   SET "productSlug" = 'dsip'
 WHERE "productName" = 'DSIP' AND "productSlug" IS NULL;
