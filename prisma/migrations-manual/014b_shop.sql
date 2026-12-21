-- 014b: shopper buy-path additions.
--
--  * wishlist_shares — one share link per shopper for their wishlist. The
--    token is the only key a visitor needs; deleting the row revokes the
--    link. userId is a plain id (no back-relation on users), unique: making a
--    new link replaces the old one.
--
-- Additive and idempotent: safe to run more than once.

CREATE TABLE IF NOT EXISTS "wishlist_shares" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "token" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "wishlist_shares_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "wishlist_shares_userId_key" ON "wishlist_shares" ("userId");
CREATE UNIQUE INDEX IF NOT EXISTS "wishlist_shares_token_key" ON "wishlist_shares" ("token");
