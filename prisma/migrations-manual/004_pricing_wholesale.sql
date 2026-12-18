-- 004: member prices, admin-only pricing economics, wholesale accounts.
-- Additive only and safe to run twice: new enum + value, two nullable
-- columns, two new tables. Nothing existing is altered, updated or dropped.
-- Apply after 001 and 002, before the deploy (psql -v ON_ERROR_STOP=1 -f).

DO $$ BEGIN
  CREATE TYPE "WholesaleStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'SUSPENDED');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

ALTER TYPE "OrderChannel" ADD VALUE IF NOT EXISTS 'WHOLESALE';

ALTER TABLE "products" ADD COLUMN IF NOT EXISTS "memberPrice" INTEGER;
ALTER TABLE "product_variants" ADD COLUMN IF NOT EXISTS "memberPrice" INTEGER;

CREATE TABLE IF NOT EXISTS "product_economics" (
    "id" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "variantKey" TEXT NOT NULL DEFAULT '',
    "variantId" TEXT,
    "supplierCost" INTEGER,
    "supplierRef" TEXT,
    "marketMedian" INTEGER,
    "wholesalePrice" INTEGER,
    "notes" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "product_economics_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "wholesale_accounts" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "userId" TEXT,
    "businessName" TEXT NOT NULL,
    "contactName" TEXT NOT NULL,
    "phone" TEXT,
    "website" TEXT,
    "businessType" TEXT,
    "taxId" TEXT,
    "shippingState" TEXT,
    "expectedVolume" TEXT,
    "message" TEXT,
    "status" "WholesaleStatus" NOT NULL DEFAULT 'PENDING',
    "adminNotes" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "reviewedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "wholesale_accounts_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "product_economics_variantId_idx" ON "product_economics"("variantId");
CREATE UNIQUE INDEX IF NOT EXISTS "product_economics_productId_variantKey_key" ON "product_economics"("productId", "variantKey");
CREATE UNIQUE INDEX IF NOT EXISTS "wholesale_accounts_email_key" ON "wholesale_accounts"("email");
CREATE UNIQUE INDEX IF NOT EXISTS "wholesale_accounts_userId_key" ON "wholesale_accounts"("userId");
CREATE INDEX IF NOT EXISTS "wholesale_accounts_status_idx" ON "wholesale_accounts"("status");

DO $$ BEGIN
  ALTER TABLE "product_economics" ADD CONSTRAINT "product_economics_productId_fkey" FOREIGN KEY ("productId") REFERENCES "products"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "product_economics" ADD CONSTRAINT "product_economics_variantId_fkey" FOREIGN KEY ("variantId") REFERENCES "product_variants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "wholesale_accounts" ADD CONSTRAINT "wholesale_accounts_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
