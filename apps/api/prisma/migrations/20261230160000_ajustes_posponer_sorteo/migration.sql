-- CreateTable
CREATE TABLE "EventPostponement" (
    "id" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "previousDate" TIMESTAMP(3) NOT NULL,
    "newDate" TIMESTAMP(3) NOT NULL,
    "reason" TEXT NOT NULL,
    "actorUserId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EventPostponement_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "EventPostponement_eventId_createdAt_idx" ON "EventPostponement"("eventId", "createdAt");

-- AddForeignKey
ALTER TABLE "EventPostponement" ADD CONSTRAINT "EventPostponement_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "Event"("id") ON DELETE CASCADE ON UPDATE CASCADE;

