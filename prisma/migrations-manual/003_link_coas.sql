-- Data only. Files existing certificates under the product they belong to.
-- Idempotent: each row changes only while it still holds the old value.
-- (Already applied in production. The testing lab is matched by the md5 of
-- its stored name so this public file does not name it; same rows matched.)
UPDATE certificates_of_analysis
   SET "productSlug" = 'cjc-1295-ipamorelin', "productName" = 'CJC-1295 + Ipamorelin', "variant" = '5mg + 5mg'
 WHERE "lotNumber" IN ('33267', '33268') AND md5("testingLab") = 'da140a3a91883d7da6a7cbaeeec54eb3'
   AND "productSlug" = 'cjc-1295-no-dac' AND "variant" = '5mg + Ipamorelin 5mg';
UPDATE certificates_of_analysis
   SET "productSlug" = 'dsip'
 WHERE "productName" = 'DSIP' AND "productSlug" IS NULL;
