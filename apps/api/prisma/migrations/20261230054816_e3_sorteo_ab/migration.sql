-- AlterTable
ALTER TABLE "EventDraw" ADD COLUMN     "blockFinalized" BOOLEAN,
ADD COLUMN     "blockTimestamp" TIMESTAMP(3),
ADD COLUMN     "crossChecked" BOOLEAN,
ADD COLUMN     "soldNumbersCount" INTEGER,
ADD COLUMN     "winnerIndex" INTEGER;

-- AlterTable
ALTER TABLE "Order" ADD COLUMN     "approvedAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "EventFreeze" (
    "id" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "frozenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "freezeAt" TIMESTAMP(3) NOT NULL,
    "closeAt" TIMESTAMP(3) NOT NULL,
    "numbers" INTEGER[],
    "numbersSha256" TEXT NOT NULL,
    "approvedOrdersCount" INTEGER NOT NULL,
    "excludedOrdersCount" INTEGER NOT NULL,
    "lateFreeze" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "EventFreeze_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "EventFreeze_eventId_key" ON "EventFreeze"("eventId");

-- AddForeignKey
ALTER TABLE "EventFreeze" ADD CONSTRAINT "EventFreeze_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "Event"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Backfill: las órdenes ya aprobadas conservan su momento de aprobación (mejor dato disponible).
UPDATE "Order" SET "approvedAt" = COALESCE("paymentValidatedAt", "updatedAt") WHERE "status" = 'APROBADA' AND "approvedAt" IS NULL;
