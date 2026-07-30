-- AlterTable
ALTER TABLE "Event" ADD COLUMN     "lotteryName" TEXT;

-- AlterTable
ALTER TABLE "EventDraw" DROP COLUMN "manualReference",
ADD COLUMN     "lotteryName" TEXT,
ADD COLUMN     "officialUrl" TEXT,
ADD COLUMN     "screenshotUrl" TEXT;
