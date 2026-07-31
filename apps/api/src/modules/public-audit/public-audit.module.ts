import { Module } from "@nestjs/common";
import { EVENT_AUDIT_REPORT_REPOSITORY } from "./domain/event-audit-report.repository";
import { PrismaEventAuditReportRepository } from "./infrastructure/prisma-event-audit-report.repository";

@Module({
  imports: [],
  controllers: [],
  providers: [
    { provide: EVENT_AUDIT_REPORT_REPOSITORY, useClass: PrismaEventAuditReportRepository },
  ],
})
export class PublicAuditModule {}
