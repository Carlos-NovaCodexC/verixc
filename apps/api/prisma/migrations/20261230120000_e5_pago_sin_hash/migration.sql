-- CreateEnum
CREATE TYPE "IncomingTransferStatus" AS ENUM ('MATCHED', 'ORPHAN');

-- AlterTable
ALTER TABLE "Order" ADD COLUMN     "excessAmount" DECIMAL(30,18),
ADD COLUMN     "payableAmount" DECIMAL(18,6);

-- CreateTable
CREATE TABLE "IncomingTransfer" (
    "id" TEXT NOT NULL,
    "txHash" TEXT NOT NULL,
    "logIndex" INTEGER NOT NULL,
    "tokenContract" TEXT NOT NULL,
    "toAddress" TEXT NOT NULL,
    "fromAddress" TEXT NOT NULL,
    "amount" DECIMAL(30,18) NOT NULL,
    "blockNumber" BIGINT NOT NULL,
    "status" "IncomingTransferStatus" NOT NULL,
    "orderId" TEXT,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "IncomingTransfer_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PaymentWatcherState" (
    "id" TEXT NOT NULL,
    "lastScannedBlock" BIGINT NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PaymentWatcherState_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RpcUsage" (
    "month" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "calls" INTEGER NOT NULL DEFAULT 0,
    "capAlertedAt" TIMESTAMP(3),

    CONSTRAINT "RpcUsage_pkey" PRIMARY KEY ("month","provider")
);

-- CreateIndex
CREATE INDEX "IncomingTransfer_status_createdAt_idx" ON "IncomingTransfer"("status", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "IncomingTransfer_txHash_logIndex_key" ON "IncomingTransfer"("txHash", "logIndex");

