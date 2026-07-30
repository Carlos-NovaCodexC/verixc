-- CreateEnum
CREATE TYPE "EventDrawStatus" AS ENUM ('PENDIENTE', 'SIN_GANADOR_REINTENTANDO', 'COMPLETADO');

-- CreateTable
CREATE TABLE "EventDraw" (
    "id" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "method" "SelectionMethod" NOT NULL,
    "status" "EventDrawStatus" NOT NULL DEFAULT 'PENDIENTE',
    "winningNumber" TEXT,
    "blockNumber" BIGINT,
    "blockHash" TEXT,
    "sha256Hash" TEXT,
    "attemptCount" INTEGER NOT NULL DEFAULT 0,
    "nextAttemptAt" TIMESTAMP(3),
    "manualReference" TEXT,
    "enteredByUserId" TEXT,
    "drawnAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EventDraw_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EventDrawWinner" (
    "id" TEXT NOT NULL,
    "eventDrawId" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EventDrawWinner_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "EventDraw_eventId_key" ON "EventDraw"("eventId");

-- CreateIndex
CREATE INDEX "EventDraw_status_nextAttemptAt_idx" ON "EventDraw"("status", "nextAttemptAt");

-- CreateIndex
CREATE UNIQUE INDEX "EventDrawWinner_orderId_key" ON "EventDrawWinner"("orderId");

-- CreateIndex
CREATE INDEX "EventDrawWinner_eventDrawId_idx" ON "EventDrawWinner"("eventDrawId");

-- AddForeignKey
ALTER TABLE "EventDraw" ADD CONSTRAINT "EventDraw_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "Event"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EventDrawWinner" ADD CONSTRAINT "EventDrawWinner_eventDrawId_fkey" FOREIGN KEY ("eventDrawId") REFERENCES "EventDraw"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EventDrawWinner" ADD CONSTRAINT "EventDrawWinner_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

