import { Inject, Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../../../core/prisma/prisma.service";
import { AuditLogEntry, NewAuditLogEntry } from "../domain/audit-log-entry";
import { AuditLogRepository } from "../domain/audit-log.repository";

@Injectable()
export class PrismaAuditLogRepository implements AuditLogRepository {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async record(entry: NewAuditLogEntry): Promise<void> {
    await this.prisma.auditLog.create({
      data: {
        actorUserId: entry.actorUserId,
        action: entry.action,
        entityType: entry.entityType,
        entityId: entry.entityId,
        ip: entry.ip ?? null,
        userAgent: entry.userAgent ?? null,
        metadata:
          entry.metadata === null ? Prisma.JsonNull : (entry.metadata as Prisma.InputJsonValue),
      },
    });
  }

  async list(query: { limit: number; before?: Date; action?: string }): Promise<AuditLogEntry[]> {
    const records = await this.prisma.auditLog.findMany({
      where: { ...(query.before && { createdAt: { lt: query.before } }), ...(query.action && { action: query.action }) },
      orderBy: { createdAt: "desc" }, take: query.limit,
    });
    return records.map((record) => ({ ...record, metadata: record.metadata === null ? null : (record.metadata as Record<string, unknown> | null) }));
  }

  async findByEntity(entityType: string, entityId: string): Promise<AuditLogEntry[]> {
    const records = await this.prisma.auditLog.findMany({ where: { entityType, entityId } });
    return records.map((record) => ({
      ...record,
      metadata:
        record.metadata === null ? null : (record.metadata as Record<string, unknown> | null),
    }));
  }
}
