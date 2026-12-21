-- 014c: stock ledger, per-product low-stock level, back-in-stock signups.
--
--  * products.lowStockThreshold — optional per-product low-stock alert level
--    (NULL = the store-wide level in Settings -> Storefront).
--  * stock_movements — one row per stock change (sale, restock, adjustment,
--    return, cancel restore, correction) with the level after it.
--  * restock_signups — "Email me when it's back" on a sold-out size.
--
-- Additive and idempotent: safe to run more than once.

ALTER TABLE "products" ADD COLUMN IF NOT EXISTS "lowStockThreshold" INTEGER;

DO $$ BEGIN
  CREATE TYPE "StockMovementReason" AS ENUM ('SALE', 'RESTOCK', 'ADJUSTMENT', 'RETURN', 'CANCEL_RESTORE', 'CORRECTION');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS "stock_movements" (
    "id" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "variantId" TEXT,
    "productName" TEXT NOT NULL,
    "variantName" TEXT,
    "delta" INTEGER NOT NULL,
    "resultingLevel" INTEGER NOT NULL,
    "reason" "StockMovementReason" NOT NULL,
    "note" TEXT,
    "actorId" TEXT,
    "actorEmail" TEXT,
    "orderId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "stock_movements_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "stock_movements_productId_createdAt_idx" ON "stock_movements" ("productId", "createdAt");
CREATE INDEX IF NOT EXISTS "stock_movements_variantId_idx" ON "stock_movements" ("variantId");
CREATE INDEX IF NOT EXISTS "stock_movements_orderId_idx" ON "stock_movements" ("orderId");
CREATE INDEX IF NOT EXISTS "stock_movements_reason_createdAt_idx" ON "stock_movements" ("reason", "createdAt");
CREATE INDEX IF NOT EXISTS "stock_movements_createdAt_idx" ON "stock_movements" ("createdAt");

CREATE TABLE IF NOT EXISTS "restock_signups" (
    "id" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "variantId" TEXT,
    "targetId" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "userId" TEXT,
    "token" TEXT NOT NULL,
    "requestedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "notifiedAt" TIMESTAMP(3),
    "cancelledAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "restock_signups_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "restock_signups_token_key" ON "restock_signups" ("token");
CREATE UNIQUE INDEX IF NOT EXISTS "restock_signups_email_targetId_key" ON "restock_signups" ("email", "targetId");
CREATE INDEX IF NOT EXISTS "restock_signups_productId_notifiedAt_idx" ON "restock_signups" ("productId", "notifiedAt");
CREATE INDEX IF NOT EXISTS "restock_signups_userId_idx" ON "restock_signups" ("userId");
