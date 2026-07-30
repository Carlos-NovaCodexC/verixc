-- AlterTable
ALTER TABLE "Order" ADD COLUMN     "paymentAmountReceived" DECIMAL(30,18),
ADD COLUMN     "paymentBlockNumber" BIGINT,
ADD COLUMN     "paymentSubmissionAttempts" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "paymentSubmittedAt" TIMESTAMP(3),
ADD COLUMN     "paymentTokenContract" TEXT,
ADD COLUMN     "paymentTxHash" TEXT,
ADD COLUMN     "paymentValidatedAt" TIMESTAMP(3),
ADD COLUMN     "staffReviewNote" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "Order_paymentTxHash_key" ON "Order"("paymentTxHash");
