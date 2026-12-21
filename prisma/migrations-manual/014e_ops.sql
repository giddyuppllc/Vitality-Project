-- 014e: store operations.
--
--  * UserRole FULFILMENT — staff who pack and ship (orders, packing slips,
--    tracking, fulfilments; never money, settings or customer records).
--  * return_requests / return_request_items — customer return requests (RMA),
--    only offered while Settings -> Fulfillment -> Returns is switched on.
--  * review_photos — optional review photos, private until the review is approved.
--  * product_questions — product Q&A, hidden until answered and published.
--
-- Additive and idempotent: safe to run more than once.

ALTER TYPE "UserRole" ADD VALUE IF NOT EXISTS 'FULFILMENT';

DO $$ BEGIN
  CREATE TYPE "ReturnStatus" AS ENUM ('REQUESTED', 'APPROVED', 'REJECTED', 'RECEIVED', 'REFUNDED', 'CLOSED');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE "ReturnReason" AS ENUM ('DAMAGED', 'WRONG_ITEM', 'MISSING_ITEM', 'NOT_AS_DESCRIBED', 'NO_LONGER_NEEDED', 'OTHER');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE "QuestionStatus" AS ENUM ('PENDING', 'PUBLISHED', 'REJECTED');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS "return_requests" (
  "id" TEXT NOT NULL,
  "orderId" TEXT NOT NULL,
  "userId" TEXT,
  "email" TEXT NOT NULL,
  "reason" "ReturnReason" NOT NULL,
  "note" TEXT,
  "status" "ReturnStatus" NOT NULL DEFAULT 'REQUESTED',
  "adminNote" TEXT,
  "restocked" BOOLEAN NOT NULL DEFAULT false,
  "decidedById" TEXT,
  "decidedAt" TIMESTAMP(3),
  "receivedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "return_requests_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "return_requests_orderId_idx" ON "return_requests" ("orderId");
CREATE INDEX IF NOT EXISTS "return_requests_userId_idx" ON "return_requests" ("userId");
CREATE INDEX IF NOT EXISTS "return_requests_status_createdAt_idx" ON "return_requests" ("status", "createdAt");

CREATE TABLE IF NOT EXISTS "return_request_items" (
  "id" TEXT NOT NULL,
  "returnId" TEXT NOT NULL,
  "orderItemId" TEXT NOT NULL,
  "quantity" INTEGER NOT NULL,
  CONSTRAINT "return_request_items_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "return_request_items_returnId_idx" ON "return_request_items" ("returnId");
DO $$ BEGIN
  ALTER TABLE "return_request_items" ADD CONSTRAINT "return_request_items_returnId_fkey" FOREIGN KEY ("returnId") REFERENCES "return_requests"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS "review_photos" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "reviewId" TEXT,
  "bucket" TEXT NOT NULL,
  "file" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "review_photos_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "review_photos_reviewId_idx" ON "review_photos" ("reviewId");
CREATE INDEX IF NOT EXISTS "review_photos_userId_createdAt_idx" ON "review_photos" ("userId", "createdAt");

CREATE TABLE IF NOT EXISTS "product_questions" (
  "id" TEXT NOT NULL,
  "productId" TEXT NOT NULL,
  "userId" TEXT,
  "email" TEXT NOT NULL,
  "name" TEXT,
  "question" TEXT NOT NULL,
  "answer" TEXT,
  "status" "QuestionStatus" NOT NULL DEFAULT 'PENDING',
  "answeredById" TEXT,
  "answeredAt" TIMESTAMP(3),
  "publishedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "product_questions_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "product_questions_productId_status_createdAt_idx" ON "product_questions" ("productId", "status", "createdAt");
CREATE INDEX IF NOT EXISTS "product_questions_status_createdAt_idx" ON "product_questions" ("status", "createdAt");
