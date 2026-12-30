-- AlterTable
ALTER TABLE "PrizeDelivery" ADD COLUMN     "verifiedAmount" DECIMAL(30,18),
ADD COLUMN     "verifiedBlockNumber" BIGINT,
ADD COLUMN     "verifiedOnChain" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "verifiedTokenContract" TEXT;

