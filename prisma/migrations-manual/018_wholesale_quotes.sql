-- 018: wholesale custom quotes + "request more information".
--
--  * WholesaleStatus gains INFO_REQUESTED (admin asked the applicant for
--    documents; their answer puts the account back to PENDING).
--  * wholesale_accounts gains two nullable columns: quoteNote (shown to the
--    business with its prices) and pricingUpdatedAt (quote version stamp).
--  * wholesale_quote_prices: per-account price per product size. No row =
--    the standard product_economics.wholesalePrice applies; offered=false =
--    that size is not offered to that account.
--  * wholesale_info_requests: what the admin asked for, the SHA-256 of the
--    one-time upload link token, its expiry, and the business's reply.
--  * wholesale_documents: files the business uploaded (stored privately in
--    private-uploads/wholesale-docs, served to admins only).
--
-- Additive only and safe to run twice: nothing existing is altered beyond
-- the new enum value and two nullable columns; nothing is updated or dropped.
-- Apply before the deploy (psql -v ON_ERROR_STOP=1 -f). Do NOT wrap in a
-- transaction: ALTER TYPE … ADD VALUE must commit before the value is used.

ALTER TYPE "WholesaleStatus" ADD VALUE IF NOT EXISTS 'INFO_REQUESTED' AFTER 'PENDING';

ALTER TABLE "wholesale_accounts" ADD COLUMN IF NOT EXISTS "quoteNote" TEXT;
ALTER TABLE "wholesale_accounts" ADD COLUMN IF NOT EXISTS "pricingUpdatedAt" TIMESTAMP(3);

CREATE TABLE IF NOT EXISTS "wholesale_quote_prices" (
    "id" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "variantKey" TEXT NOT NULL DEFAULT '',
    "price" INTEGER,
    "offered" BOOLEAN NOT NULL DEFAULT true,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "wholesale_quote_prices_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "wholesale_info_requests" (
    "id" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "items" TEXT[],
    "message" TEXT,
    "tokenHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "reply" TEXT,
    "respondedAt" TIMESTAMP(3),
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "wholesale_info_requests_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "wholesale_documents" (
    "id" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "requestId" TEXT,
    "storageKey" TEXT NOT NULL,
    "fileName" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "wholesale_documents_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "wholesale_quote_prices_accountId_productId_variantKey_key" ON "wholesale_quote_prices"("accountId", "productId", "variantKey");
CREATE INDEX IF NOT EXISTS "wholesale_quote_prices_productId_idx" ON "wholesale_quote_prices"("productId");
CREATE UNIQUE INDEX IF NOT EXISTS "wholesale_info_requests_tokenHash_key" ON "wholesale_info_requests"("tokenHash");
CREATE INDEX IF NOT EXISTS "wholesale_info_requests_accountId_idx" ON "wholesale_info_requests"("accountId");
CREATE UNIQUE INDEX IF NOT EXISTS "wholesale_documents_storageKey_key" ON "wholesale_documents"("storageKey");
CREATE INDEX IF NOT EXISTS "wholesale_documents_accountId_idx" ON "wholesale_documents"("accountId");

DO $$ BEGIN
  ALTER TABLE "wholesale_quote_prices" ADD CONSTRAINT "wholesale_quote_prices_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "wholesale_accounts"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "wholesale_quote_prices" ADD CONSTRAINT "wholesale_quote_prices_productId_fkey" FOREIGN KEY ("productId") REFERENCES "products"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "wholesale_info_requests" ADD CONSTRAINT "wholesale_info_requests_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "wholesale_accounts"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "wholesale_documents" ADD CONSTRAINT "wholesale_documents_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "wholesale_accounts"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "wholesale_documents" ADD CONSTRAINT "wholesale_documents_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "wholesale_info_requests"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
