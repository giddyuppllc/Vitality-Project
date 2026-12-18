-- 008: indexes for the store's catalogue and order lookups.
-- Additive only and safe to run twice (IF NOT EXISTS). Postgres does not
-- index foreign keys by itself, so every "sizes / images / reviews of this
-- product" and "orders of this user" read was a sequential scan. Names match
-- what `prisma db push` creates for the @@index lines in schema.prisma.
-- Plain CREATE INDEX (not CONCURRENTLY): these tables are small and the lock
-- lasts milliseconds. psql -v ON_ERROR_STOP=1 -f 008_perf_indexes.sql

CREATE INDEX IF NOT EXISTS "products_categoryId_idx" ON "products"("categoryId");
CREATE INDEX IF NOT EXISTS "product_variants_productId_idx" ON "product_variants"("productId");
CREATE INDEX IF NOT EXISTS "product_images_productId_position_idx" ON "product_images"("productId", "position");
CREATE INDEX IF NOT EXISTS "reviews_productId_approved_createdAt_idx" ON "reviews"("productId", "approved", "createdAt");
CREATE INDEX IF NOT EXISTS "reviews_userId_idx" ON "reviews"("userId");
CREATE INDEX IF NOT EXISTS "orders_userId_idx" ON "orders"("userId");
CREATE INDEX IF NOT EXISTS "order_items_orderId_idx" ON "order_items"("orderId");
CREATE INDEX IF NOT EXISTS "order_items_productId_idx" ON "order_items"("productId");
