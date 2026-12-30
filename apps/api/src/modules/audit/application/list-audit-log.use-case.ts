import { BadRequestException, Inject, Injectable } from "@nestjs/common";
import { AuditLogEntry } from "../domain/audit-log-entry";
import { AUDIT_LOG_REPOSITORY, AuditLogRepository } from "../domain/audit-log.repository";

export const AUDIT_LOG_MAX_PAGE = 200;
export const AUDIT_LOG_DEFAULT_PAGE = 50;

@Injectable()
export class ListAuditLogUseCase {
  constructor(@Inject(AUDIT_LOG_REPOSITORY) private readonly repository: AuditLogRepository) {}

  /** Solo lectura: el log interno nunca se modifica ni se borra desde aquí. */
  async execute(input: { limit?: number; before?: string; action?: string }): Promise<AuditLogEntry[]> {
    const limit = Math.min(Math.max(Math.trunc(input.limit ?? AUDIT_LOG_DEFAULT_PAGE) || AUDIT_LOG_DEFAULT_PAGE, 1), AUDIT_LOG_MAX_PAGE);
    let before: Date | undefined;
    if (input.before) {
      before = new Date(input.before);
      if (Number.isNaN(before.getTime())) throw new BadRequestException("fecha inválida");
    }
    return this.repository.list({ limit, before, action: input.action?.trim() || undefined });
  }
}
