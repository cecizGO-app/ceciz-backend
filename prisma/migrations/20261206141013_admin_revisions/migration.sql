/*
  Warnings:

  - The values [CO_WEB] on the enum `PoOrderType` will be removed. If these variants are still used in the database, this will fail.

*/
-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.

UPDATE "po_album" SET "orderType" = 'PO_ALBUM' WHERE "orderType" = 'CO_WEB';
ALTER TYPE "NotificationType" ADD VALUE 'BUYER_ACCOUNT_APPROVED';
ALTER TYPE "NotificationType" ADD VALUE 'BUYER_ACCOUNT_REJECTED';

-- AlterEnum
BEGIN;
CREATE TYPE "PoOrderType_new" AS ENUM ('PO_ALBUM');
ALTER TABLE "public"."po_album" ALTER COLUMN "orderType" DROP DEFAULT;
ALTER TABLE "po_album" ALTER COLUMN "orderType" TYPE "PoOrderType_new" USING ("orderType"::text::"PoOrderType_new");
ALTER TYPE "PoOrderType" RENAME TO "PoOrderType_old";
ALTER TYPE "PoOrderType_new" RENAME TO "PoOrderType";
DROP TYPE "public"."PoOrderType_old";
ALTER TABLE "po_album" ALTER COLUMN "orderType" SET DEFAULT 'PO_ALBUM';
COMMIT;

-- AlterTable
ALTER TABLE "batches" ADD COLUMN     "doneLaba" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "doneLabaAt" TIMESTAMP(3),
ADD COLUMN     "hargaCoShopee" DECIMAL(14,2),
ADD COLUMN     "hargaTagihanWh" DECIMAL(14,2),
ADD COLUMN     "labaKotor" DECIMAL(14,2),
ADD COLUMN     "pemasukanTax" DECIMAL(14,2),
ADD COLUMN     "rateSeller" DECIMAL(14,4),
ADD COLUMN     "selisihTax" DECIMAL(14,2),
ADD COLUMN     "tagihanFreebies" DECIMAL(14,2),
ADD COLUMN     "tagihanPc" DECIMAL(14,2);

-- AlterTable
ALTER TABLE "tax_invoices" ADD COLUMN     "penaltyWaived" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "penaltyWaivedAt" TIMESTAMP(3),
ADD COLUMN     "penaltyWaivedById" TEXT,
ADD COLUMN     "penaltyWaivedReason" TEXT;

-- CreateTable
CREATE TABLE "wh_invoices" (
    "id" TEXT NOT NULL,
    "whInvoiceTotal" DECIMAL(14,2) NOT NULL,
    "invoiceDate" TIMESTAMP(3) NOT NULL,
    "coveredBatchIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "allocationDetail" JSONB,
    "notes" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "wh_invoices_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "audit_logs" (
    "id" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "actorId" TEXT NOT NULL,
    "actorName" TEXT,
    "actorRole" "Role",
    "entityType" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_logs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "wh_invoices_invoiceDate_idx" ON "wh_invoices"("invoiceDate");

-- CreateIndex
CREATE INDEX "audit_logs_action_idx" ON "audit_logs"("action");

-- CreateIndex
CREATE INDEX "audit_logs_actorId_idx" ON "audit_logs"("actorId");

-- CreateIndex
CREATE INDEX "audit_logs_createdAt_idx" ON "audit_logs"("createdAt");
