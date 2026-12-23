-- 019: membership card billing through QuickBooks Payments.
--
--   memberships          card-on-file columns (Intuit ids + the card's public
--                        face only: brand, last 4, expiry) and the decline
--                        counters the renewal cron uses.
--   membership_charges   one row per card attempt on a membership invoice;
--                        (orderId, attempt) and requestId unique = no double
--                        charge on a retry or two cron runs at once.
--   integration_tokens   the store's QuickBooks connection, tokens sealed
--                        under QBO_ENC_KEY.
--
-- Additive and idempotent: safe to run more than once. No data is written.

ALTER TABLE "memberships" ADD COLUMN IF NOT EXISTS "qboCustomerId" TEXT;
ALTER TABLE "memberships" ADD COLUMN IF NOT EXISTS "cardId" TEXT;
ALTER TABLE "memberships" ADD COLUMN IF NOT EXISTS "cardBrand" TEXT;
ALTER TABLE "memberships" ADD COLUMN IF NOT EXISTS "cardLast4" TEXT;
ALTER TABLE "memberships" ADD COLUMN IF NOT EXISTS "cardExpMonth" INTEGER;
ALTER TABLE "memberships" ADD COLUMN IF NOT EXISTS "cardExpYear" INTEGER;
ALTER TABLE "memberships" ADD COLUMN IF NOT EXISTS "cardFailures" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "memberships" ADD COLUMN IF NOT EXISTS "lastCardError" TEXT;
ALTER TABLE "memberships" ADD COLUMN IF NOT EXISTS "nextCardAttemptAt" TIMESTAMP(3);
ALTER TABLE "memberships" ADD COLUMN IF NOT EXISTS "cardLockUntil" TIMESTAMP(3);

CREATE TABLE IF NOT EXISTS "membership_charges" (
    "id" TEXT NOT NULL,
    "membershipId" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "attempt" INTEGER NOT NULL,
    "requestId" TEXT NOT NULL,
    "trigger" TEXT NOT NULL,
    "amountCents" INTEGER NOT NULL,
    "cardId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "chargeId" TEXT,
    "message" TEXT,
    "refundedCents" INTEGER NOT NULL DEFAULT 0,
    "salesReceiptId" TEXT,
    "bookError" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "membership_charges_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "membership_charges_requestId_key" ON "membership_charges"("requestId");
CREATE UNIQUE INDEX IF NOT EXISTS "membership_charges_orderId_attempt_key" ON "membership_charges"("orderId", "attempt");
CREATE INDEX IF NOT EXISTS "membership_charges_membershipId_idx" ON "membership_charges"("membershipId");
CREATE INDEX IF NOT EXISTS "membership_charges_status_idx" ON "membership_charges"("status");

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'membership_charges_membershipId_fkey') THEN
    ALTER TABLE "membership_charges"
      ADD CONSTRAINT "membership_charges_membershipId_fkey"
      FOREIGN KEY ("membershipId") REFERENCES "memberships"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS "integration_tokens" (
    "id" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "realmId" TEXT NOT NULL,
    "sealed" TEXT NOT NULL,
    "accessExpiresAt" TIMESTAMP(3) NOT NULL,
    "refreshExpiresAt" TIMESTAMP(3),
    "companyName" TEXT,
    "connectedBy" TEXT,
    "connectedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "refreshedAt" TIMESTAMP(3),
    "lastError" TEXT,
    "itemId" TEXT,
    "version" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "integration_tokens_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "integration_tokens_provider_key" ON "integration_tokens"("provider");
