import { Module } from "@nestjs/common";
import { EVENT_AUDIT_REPORT_REPOSITORY } from "./domain/event-audit-report.repository";
import { PrismaEventAuditReportRepository } from "./infrastructure/prisma-event-audit-report.repository";
import { LocalAuditPdfStorageService } from "./infrastructure/local-audit-pdf-storage.service";
import { PUBLIC_AUDIT_DATA_REPOSITORY } from "./domain/public-audit-data.repository";
import { PrismaPublicAuditDataRepository } from "./infrastructure/prisma-public-audit-data.repository";

@Module({
  imports: [],
  controllers: [],
  providers: [
    { provide: EVENT_AUDIT_REPORT_REPOSITORY, useClass: PrismaEventAuditReportRepository },
    { provide: PUBLIC_AUDIT_DATA_REPOSITORY, useClass: PrismaPublicAuditDataRepository },
    LocalAuditPdfStorageService,
  ],
})
export class PublicAuditModule {}
