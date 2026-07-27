import { AuditLogEntry, NewAuditLogEntry } from "./audit-log-entry";

export const AUDIT_LOG_REPOSITORY = Symbol("AuditLogRepository");

export interface AuditLogRepository {
  record(entry: NewAuditLogEntry): Promise<void>;
  findByEntity(entityType: string, entityId: string): Promise<AuditLogEntry[]>;
}
