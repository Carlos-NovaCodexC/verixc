import { Module } from "@nestjs/common";
import { AUDIT_LOG_REPOSITORY } from "./domain/audit-log.repository";
import { PrismaAuditLogRepository } from "./infrastructure/prisma-audit-log.repository";
import { RecordAuditEventUseCase } from "./application/record-audit-event.use-case";

@Module({
  providers: [
    { provide: AUDIT_LOG_REPOSITORY, useClass: PrismaAuditLogRepository },
    RecordAuditEventUseCase,
  ],
  exports: [RecordAuditEventUseCase, AUDIT_LOG_REPOSITORY],
})
export class AuditModule {}
