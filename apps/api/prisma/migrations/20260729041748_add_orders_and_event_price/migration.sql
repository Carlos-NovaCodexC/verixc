/*
  Warnings:

  - Added the required column `numberPrice` to the `Event` table without a default value. This is not possible if the table is not empty.

*/
-- CreateEnum
CREATE TYPE "OrderStatus" AS ENUM ('RESERVADA', 'PAGO_EN_VERIFICACION', 'APROBADA', 'RECHAZADA', 'EXPIRADA', 'CANCELADA', 'REQUIERE_REVISION');

-- AlterTable
ALTER TABLE "Event" ADD COLUMN     "numberPrice" DECIMAL(18,6) NOT NULL DEFAULT 0;
ALTER TABLE "Event" ALTER COLUMN "numberPrice" DROP DEFAULT;

-- CreateTable
CREATE TABLE "Order" (
    "id" TEXT NOT NULL,
    "accessToken" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "publicName" TEXT NOT NULL,
    "whatsapp" TEXT NOT NULL,
    "telegram" TEXT,
    "email" TEXT,
    "quantity" INTEGER NOT NULL,
    "unitPrice" DECIMAL(18,6) NOT NULL,
    "totalValue" DECIMAL(18,6) NOT NULL,
    "currency" "CampaignCurrency" NOT NULL,
    "status" "OrderStatus" NOT NULL DEFAULT 'RESERVADA',
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "ip" TEXT,
    "userAgent" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Order_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OrderNumber" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "number" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OrderNumber_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Order_accessToken_key" ON "Order"("accessToken");

-- CreateIndex
CREATE INDEX "Order_eventId_status_idx" ON "Order"("eventId", "status");

-- CreateIndex
CREATE INDEX "Order_accessToken_idx" ON "Order"("accessToken");

-- CreateIndex
CREATE INDEX "Order_expiresAt_idx" ON "Order"("expiresAt");

-- CreateIndex
CREATE INDEX "Order_whatsapp_idx" ON "Order"("whatsapp");

-- CreateIndex
CREATE INDEX "OrderNumber_eventId_number_idx" ON "OrderNumber"("eventId", "number");

-- AddForeignKey
ALTER TABLE "Order" ADD CONSTRAINT "Order_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "Event"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrderNumber" ADD CONSTRAINT "OrderNumber_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE CASCADE ON UPDATE CASCADE;
