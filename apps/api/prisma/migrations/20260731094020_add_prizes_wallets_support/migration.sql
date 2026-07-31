-- CreateEnum
CREATE TYPE "SupportChannelType" AS ENUM ('WHATSAPP', 'TELEGRAM');

-- CreateTable
CREATE TABLE "EventReceivingWallet" (
    "id" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "address" TEXT NOT NULL,
    "label" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deactivatedAt" TIMESTAMP(3),

    CONSTRAINT "EventReceivingWallet_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PrizeDelivery" (
    "id" TEXT NOT NULL,
    "eventDrawWinnerId" TEXT NOT NULL,
    "destinationWallet" TEXT NOT NULL,
    "deliveryTxHash" TEXT NOT NULL,
    "deliveredAt" TIMESTAMP(3) NOT NULL,
    "registeredByUserId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PrizeDelivery_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SupportChannel" (
    "id" TEXT NOT NULL,
    "type" "SupportChannelType" NOT NULL,
    "handle" TEXT NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SupportChannel_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "EventReceivingWallet_eventId_idx" ON "EventReceivingWallet"("eventId");

-- CreateIndex
CREATE UNIQUE INDEX "PrizeDelivery_eventDrawWinnerId_key" ON "PrizeDelivery"("eventDrawWinnerId");

-- CreateIndex
CREATE UNIQUE INDEX "PrizeDelivery_deliveryTxHash_key" ON "PrizeDelivery"("deliveryTxHash");

-- AddForeignKey
ALTER TABLE "EventReceivingWallet" ADD CONSTRAINT "EventReceivingWallet_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "Event"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PrizeDelivery" ADD CONSTRAINT "PrizeDelivery_eventDrawWinnerId_fkey" FOREIGN KEY ("eventDrawWinnerId") REFERENCES "EventDrawWinner"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Índice único parcial: como máximo una EventReceivingWallet activa por
-- evento. Defensa en profundidad además de la transacción atómica de
-- aplicación (Tarea 2) — no soportado directamente por la sintaxis de
-- schema.prisma, se escribe a mano (mismo patrón ya usado en este proyecto
-- para SQL no generable automáticamente).
CREATE UNIQUE INDEX "EventReceivingWallet_eventId_active_unique"
ON "EventReceivingWallet" ("eventId") WHERE "isActive" = true;

-- Migración de datos: cada Event.receivingWalletAddress no-nulo existente
-- se convierte en su primera fila histórica activa. createdByUserId se
-- completa desde el actor del EVENT_RECEIVING_WALLET_CHANGED más antiguo
-- en AuditLog para ese evento si existe; si no hay ninguno, queda NULL
-- (caso legítimo, ver spec Módulo 6 sección 2.1 — no es un placeholder).
INSERT INTO "EventReceivingWallet" (id, "eventId", address, "isActive", "createdByUserId", "createdAt")
SELECT
  gen_random_uuid()::text,
  e.id,
  e."receivingWalletAddress",
  true,
  (
    SELECT a."actorUserId" FROM "AuditLog" a
    WHERE a."entityId" = e.id AND a.action = 'EVENT_RECEIVING_WALLET_CHANGED'
    ORDER BY a."createdAt" ASC LIMIT 1
  ),
  now()
FROM "Event" e
WHERE e."receivingWalletAddress" IS NOT NULL;
