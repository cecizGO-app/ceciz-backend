-- CreateEnum
CREATE TYPE "BuyerApprovalStatus" AS ENUM ('UNSUBMITTED', 'PENDING', 'APPROVED', 'REJECTED');

-- CreateEnum
CREATE TYPE "AuditAction" AS ENUM ('APPROVE_BUYER', 'REJECT_BUYER', 'APPROVE_PAYMENT', 'REJECT_PAYMENT', 'WAIVE_PENALTY', 'OPER_SLOT', 'DELETE_CASHFLOW');

-- AlterEnum
ALTER TYPE "NotificationType" ADD VALUE IF NOT EXISTS 'BUYER_ACCOUNT_APPROVED';
ALTER TYPE "NotificationType" ADD VALUE IF NOT EXISTS 'BUYER_ACCOUNT_REJECTED';

-- AlterTable: user
ALTER TABLE "user"
  ADD COLUMN "dnLine" TEXT,
  ADD COLUMN "modulePermissions" JSONB;

ALTER TABLE "user" ALTER COLUMN "approvalStatus" DROP DEFAULT;
ALTER TABLE "user" ALTER COLUMN "approvalStatus" TYPE "BuyerApprovalStatus" USING ("approvalStatus"::text::"BuyerApprovalStatus");
ALTER TABLE "user" ALTER COLUMN "approvalStatus" SET DEFAULT 'UNSUBMITTED';

-- AlterTable: batches
ALTER TABLE "batches"
  ADD COLUMN "rateSeller" DECIMAL(14,4),
  ADD COLUMN "tagihanPc" DECIMAL(14,2),
  ADD COLUMN "tagihanFreebies" DECIMAL(14,2) NOT NULL DEFAULT 0,
  ADD COLUMN "doneLaba" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "doneLabaAt" TIMESTAMP(3);

-- AlterTable: tracking
ALTER TABLE "tracking"
  ADD COLUMN "isBilled" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable: tax_invoices
ALTER TABLE "tax_invoices"
  ADD COLUMN "penaltyWaived" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "penaltyWaivedReason" TEXT,
  ADD COLUMN "penaltyWaivedAt" TIMESTAMP(3),
  ADD COLUMN "penaltyWaivedById" TEXT;

-- CreateTable: wh_invoices
CREATE TABLE "wh_invoices" (
    "id" TEXT NOT NULL,
    "whInvoiceTotal" DECIMAL(14,2) NOT NULL,
    "coveredBatchIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "allocationRatio" JSONB NOT NULL,
    "allocatedAmount" JSONB NOT NULL,
    "invoiceDate" TIMESTAMP(3) NOT NULL,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "wh_invoices_pkey" PRIMARY KEY ("id")
);

-- CreateTable: audit_logs
CREATE TABLE "audit_logs" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "action" "AuditAction" NOT NULL,
    "targetId" TEXT NOT NULL,
    "reason" TEXT,
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_logs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "wh_invoices_invoiceDate_idx" ON "wh_invoices"("invoiceDate");
CREATE INDEX "audit_logs_userId_idx" ON "audit_logs"("userId");
CREATE INDEX "audit_logs_action_idx" ON "audit_logs"("action");
CREATE INDEX "audit_logs_targetId_idx" ON "audit_logs"("targetId");
CREATE INDEX "audit_logs_createdAt_idx" ON "audit_logs"("createdAt");

-- AddForeignKey
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;
