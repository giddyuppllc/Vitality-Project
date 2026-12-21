-- 014d: account security, privacy, refer-a-friend and gift codes.
--
--  * account_sessions — one row per signed-in device (sign out everywhere)
--  * user_two_factor, two_factor_recovery_codes — two-step sign-in (TOTP)
--  * gift_codes — admin-issued codes redeemed into store credit
--  * customer_referral_codes, customer_referrals — refer-a-friend
--  * CreditTxType GIFT_CODE
--
-- Additive and idempotent: safe to run more than once.

-- Enum value first, outside any transaction block.
ALTER TYPE "CreditTxType" ADD VALUE IF NOT EXISTS 'GIFT_CODE';

CREATE TABLE IF NOT EXISTS "account_sessions" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "userAgent" TEXT,
    "ip" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revokedAt" TIMESTAMP(3),
    "revokedReason" TEXT,
    CONSTRAINT "account_sessions_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "account_sessions_userId_createdAt_idx" ON "account_sessions"("userId", "createdAt");

CREATE TABLE IF NOT EXISTS "user_two_factor" (
    "userId" TEXT NOT NULL,
    "pendingSecret" TEXT,
    "pendingAt" TIMESTAMP(3),
    "lastUsedStep" INTEGER NOT NULL DEFAULT 0,
    "enabledAt" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "user_two_factor_pkey" PRIMARY KEY ("userId")
);

CREATE TABLE IF NOT EXISTS "two_factor_recovery_codes" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "codeHash" TEXT NOT NULL,
    "usedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "two_factor_recovery_codes_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "two_factor_recovery_codes_codeHash_key" ON "two_factor_recovery_codes"("codeHash");
CREATE INDEX IF NOT EXISTS "two_factor_recovery_codes_userId_idx" ON "two_factor_recovery_codes"("userId");

CREATE TABLE IF NOT EXISTS "gift_codes" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "amountCents" INTEGER NOT NULL,
    "recipientEmail" TEXT,
    "note" TEXT,
    "expiresAt" TIMESTAMP(3),
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "redeemedAt" TIMESTAMP(3),
    "redeemedByUserId" TEXT,
    "voidedAt" TIMESTAMP(3),
    "voidedById" TEXT,
    CONSTRAINT "gift_codes_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "gift_codes_code_key" ON "gift_codes"("code");
CREATE INDEX IF NOT EXISTS "gift_codes_createdAt_idx" ON "gift_codes"("createdAt");
CREATE INDEX IF NOT EXISTS "gift_codes_redeemedByUserId_idx" ON "gift_codes"("redeemedByUserId");

CREATE TABLE IF NOT EXISTS "customer_referral_codes" (
    "userId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "customer_referral_codes_pkey" PRIMARY KEY ("userId")
);
CREATE UNIQUE INDEX IF NOT EXISTS "customer_referral_codes_code_key" ON "customer_referral_codes"("code");

CREATE TABLE IF NOT EXISTS "customer_referrals" (
    "id" TEXT NOT NULL,
    "referrerUserId" TEXT NOT NULL,
    "referredUserId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "reason" TEXT,
    "orderId" TEXT,
    "referrerRewardCents" INTEGER NOT NULL DEFAULT 0,
    "friendRewardCents" INTEGER NOT NULL DEFAULT 0,
    "rewardedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "customer_referrals_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "customer_referrals_referredUserId_key" ON "customer_referrals"("referredUserId");
CREATE INDEX IF NOT EXISTS "customer_referrals_referrerUserId_createdAt_idx" ON "customer_referrals"("referrerUserId", "createdAt");
CREATE INDEX IF NOT EXISTS "customer_referrals_createdAt_idx" ON "customer_referrals"("createdAt");
