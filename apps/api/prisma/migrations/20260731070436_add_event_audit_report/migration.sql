-- CreateTable
CREATE TABLE "EventAuditReport" (
    "id" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "pdfPath" TEXT NOT NULL,
    "pdfSha256" TEXT NOT NULL,
    "participantCount" INTEGER NOT NULL,
    "generatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EventAuditReport_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "EventAuditReport_eventId_key" ON "EventAuditReport"("eventId");

-- CreateIndex
CREATE UNIQUE INDEX "EventAuditReport_pdfSha256_key" ON "EventAuditReport"("pdfSha256");

-- AddForeignKey
ALTER TABLE "EventAuditReport" ADD CONSTRAINT "EventAuditReport_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "Event"("id") ON DELETE CASCADE ON UPDATE CASCADE;
