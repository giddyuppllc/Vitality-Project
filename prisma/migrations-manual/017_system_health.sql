-- 017: admin System health — server error log.
--
-- One row per distinct server error (fingerprint = source + message + top
-- stack frame); repeats bump "count" / "lastSeenAt". Read by the owner at
-- /admin/system. Cron runs are already recorded in "cron_runs".
--
-- Additive and idempotent: safe to run more than once.

CREATE TABLE IF NOT EXISTS "server_errors" (
    "id" TEXT NOT NULL,
    "fingerprint" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "stack" TEXT,
    "path" TEXT,
    "method" TEXT,
    "digest" TEXT,
    "count" INTEGER NOT NULL DEFAULT 1,
    "firstSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "server_errors_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "server_errors_fingerprint_key" ON "server_errors"("fingerprint");
CREATE INDEX IF NOT EXISTS "server_errors_lastSeenAt_idx" ON "server_errors"("lastSeenAt");
