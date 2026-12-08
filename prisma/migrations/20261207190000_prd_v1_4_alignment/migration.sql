-- CreateEnum
CREATE TYPE "BuyerApprovalStatus" AS ENUM ('UNSUBMITTED', 'PENDING', 'APPROVED', 'REJECTED');

-- AlterTable: user
ALTER TABLE "user"
  ADD COLUMN "dnLine" TEXT,
  ADD COLUMN "modulePermissions" JSONB;

ALTER TABLE "user" ALTER COLUMN "approvalStatus" DROP DEFAULT;
ALTER TABLE "user" ALTER COLUMN "approvalStatus" TYPE "BuyerApprovalStatus" USING ("approvalStatus"::text::"BuyerApprovalStatus");
ALTER TABLE "user" ALTER COLUMN "approvalStatus" SET DEFAULT 'UNSUBMITTED';

-- AlterTable: tracking
ALTER TABLE "tracking"
  ADD COLUMN "isBilled" BOOLEAN NOT NULL DEFAULT false;
