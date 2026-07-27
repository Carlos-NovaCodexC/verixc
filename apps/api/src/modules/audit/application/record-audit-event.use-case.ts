import { Inject, Injectable } from "@nestjs/common";
import { createAuditLogEntry, NewAuditLogEntry } from "../domain/audit-log-entry";
import { AUDIT_LOG_REPOSITORY, AuditLogRepository } from "../domain/audit-log.repository";

@Injectable()
export class RecordAuditEventUseCase {
  constructor(
    @Inject(AUDIT_LOG_REPOSITORY) private readonly repository: AuditLogRepository,
  ) {}

  execute(input: NewAuditLogEntry): Promise<void> {
    return this.repository.record(createAuditLogEntry(input));
  }
}
