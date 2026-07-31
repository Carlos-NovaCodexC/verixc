import { Inject, Injectable } from "@nestjs/common";
import { PrismaService } from "../../../core/prisma/prisma.service";
import { DrawAttemptAction, DrawAttemptHistoryEntry, DrawAttemptHistoryRepository } from "../domain/draw-attempt-history";

const RELEVANT_ACTIONS: DrawAttemptAction[] = [
  "DRAW_NO_WINNER", "DRAW_PROVIDER_ANOMALY", "DRAW_RPC_UNAVAILABLE", "DRAW_COMPLETED", "MANUAL_DRAW_RECORDED",
];

// Whitelist estricta por acción — nunca se serializa el objeto AuditLog
// completo. actorUserId/ip/userAgent (datos internos) quedan siempre
// fuera, sin importar qué contenga metadata.
const FIELD_WHITELIST: Record<DrawAttemptAction, string[]> = {
  DRAW_NO_WINNER: ["blockNumber", "blockHash", "computedNumber", "sha256Hash"],
  DRAW_PROVIDER_ANOMALY: ["ankrSummary", "chainstackSummary"],
  DRAW_RPC_UNAVAILABLE: [],
  DRAW_COMPLETED: ["winningNumber", "blockNumber", "blockHash", "sha256Hash"],
  MANUAL_DRAW_RECORDED: ["winningNumber", "lotteryName", "officialUrl", "screenshotUrl"],
};

@Injectable()
export class PrismaDrawAttemptHistoryRepository implements DrawAttemptHistoryRepository {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async listByEvent(eventId: string): Promise<DrawAttemptHistoryEntry[]> {
    const rows = await this.prisma.auditLog.findMany({
      where: { entityType: "Event", entityId: eventId, action: { in: RELEVANT_ACTIONS } },
      orderBy: { createdAt: "asc" },
      select: { action: true, createdAt: true, metadata: true },
    });

    return rows.map((row) => {
      const action = row.action as DrawAttemptAction;
      const rawMetadata = (row.metadata as Record<string, unknown> | null) ?? {};
      const detail: Record<string, unknown> = {};
      for (const field of FIELD_WHITELIST[action]) {
        if (field in rawMetadata) detail[field] = rawMetadata[field];
      }
      return { action, createdAt: row.createdAt, detail };
    });
  }
}
