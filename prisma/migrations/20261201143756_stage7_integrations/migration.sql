-- DropForeignKey
ALTER TABLE "Lead" DROP CONSTRAINT "Lead_responsibleId_fkey";

-- AlterTable
ALTER TABLE "Lead" ADD COLUMN     "receivedAt" TIMESTAMP(3),
ALTER COLUMN "responsibleId" DROP NOT NULL;

-- CreateTable
CREATE TABLE "LeadDistributionRule" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "sourceId" TEXT NOT NULL,
    "mode" "DistributionMode" NOT NULL,
    "fixedUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LeadDistributionRule_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "LeadDistributionRule_organizationId_sourceId_key" ON "LeadDistributionRule"("organizationId", "sourceId");

-- AddForeignKey
ALTER TABLE "LeadDistributionRule" ADD CONSTRAINT "LeadDistributionRule_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LeadDistributionRule" ADD CONSTRAINT "LeadDistributionRule_sourceId_fkey" FOREIGN KEY ("sourceId") REFERENCES "LeadSource"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LeadDistributionRule" ADD CONSTRAINT "LeadDistributionRule_fixedUserId_fkey" FOREIGN KEY ("fixedUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Lead" ADD CONSTRAINT "Lead_responsibleId_fkey" FOREIGN KEY ("responsibleId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
