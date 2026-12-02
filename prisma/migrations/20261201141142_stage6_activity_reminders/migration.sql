-- AlterEnum
ALTER TYPE "EntityType" ADD VALUE 'ACTIVITY';

-- AlterTable
ALTER TABLE "Activity" ADD COLUMN     "reminderSent" BOOLEAN NOT NULL DEFAULT false;
