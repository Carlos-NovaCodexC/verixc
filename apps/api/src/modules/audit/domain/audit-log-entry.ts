export interface NewAuditLogEntry {
  actorUserId: string | null;
  action: string;
  entityType: string;
  entityId: string | null;
  ip?: string | null;
  userAgent?: string | null;
  metadata?: Record<string, unknown> | null;
}

export interface AuditLogEntry extends NewAuditLogEntry {
  id: string;
  createdAt: Date;
}

export function createAuditLogEntry(input: NewAuditLogEntry): NewAuditLogEntry {
  if (!input.action.trim()) {
    throw new Error("action no puede estar vacío");
  }
  return input;
}
