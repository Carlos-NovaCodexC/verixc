-- AlterEnum
ALTER TYPE "OrderStatus" ADD VALUE 'EXCLUIDA_DEVOLUCION';

-- AlterTable
ALTER TABLE "Event" ADD COLUMN     "drawRuleVersion" INTEGER NOT NULL DEFAULT 1,
ADD COLUMN     "prizeAmount" DECIMAL(30,18),
ADD COLUMN     "prizeCurrency" "CampaignCurrency";

-- AlterTable
ALTER TABLE "Order" DROP COLUMN "email";

