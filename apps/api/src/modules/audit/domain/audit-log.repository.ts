import { AuditLogEntry, NewAuditLogEntry } from "./audit-log-entry";

export const AUDIT_LOG_REPOSITORY = Symbol("AuditLogRepository");

export interface AuditLogRepository {
  record(entry: NewAuditLogEntry): Promise<void>;
  /** Más recientes primero. `before` pagina por fecha. */
  list(query: { limit: number; before?: Date; action?: string }): Promise<AuditLogEntry[]>;
  findByEntity(entityType: string, entityId: string): Promise<AuditLogEntry[]>;
}
