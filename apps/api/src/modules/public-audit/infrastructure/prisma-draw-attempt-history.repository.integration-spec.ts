import { Prisma } from "@prisma/client";
import { PrismaService } from "../../../core/prisma/prisma.service";
import { PrismaDrawAttemptHistoryRepository } from "./prisma-draw-attempt-history.repository";

describe("PrismaDrawAttemptHistoryRepository (integración)", () => {
  let prisma: PrismaService;
  let repository: PrismaDrawAttemptHistoryRepository;
  const eventId = "audit-log-history-test-event";
  const createdLogIds: string[] = [];

  beforeAll(async () => {
    prisma = new PrismaService();
    await prisma.$connect();
    repository = new PrismaDrawAttemptHistoryRepository(prisma);
  });

  afterAll(async () => {
    await prisma.auditLog.deleteMany({ where: { id: { in: createdLogIds } } }).catch(() => undefined);
    await prisma.$disconnect();
  });

  async function seedLog(action: string, metadata: Record<string, unknown> | null, createdAt: Date) {
    const entry = await prisma.auditLog.create({
      data: {
        actorUserId: "admin-interno-secreto", action, entityType: "Event", entityId: eventId,
        ip: "203.0.113.99", userAgent: "Mozilla/5.0 dato interno",
        metadata: metadata === null ? Prisma.JsonNull : (metadata as Prisma.InputJsonValue), createdAt,
      },
    });
    createdLogIds.push(entry.id);
  }

  it("lista solo las acciones relevantes de sorteo, en orden cronológico, y JAMÁS expone actorUserId/ip/userAgent", async () => {
    await seedLog("DRAW_NO_WINNER", { blockNumber: "111", blockHash: "0xaaa", computedNumber: "05", sha256Hash: "hash1" }, new Date("2026-01-01T00:00:00.000Z"));
    await seedLog("DRAW_PROVIDER_ANOMALY", { ankrSummary: "bloque 111, hash=0xaaa", chainstackSummary: "bloque 111, hash=0xbbb" }, new Date("2026-01-01T00:05:00.000Z"));
    await seedLog("DRAW_RPC_UNAVAILABLE", null, new Date("2026-01-01T00:10:00.000Z"));
    await seedLog("DRAW_COMPLETED", { winningNumber: "07", blockNumber: "222", blockHash: "0xccc", sha256Hash: "hash2" }, new Date("2026-01-01T00:15:00.000Z"));
    // Acción irrelevante (de otro módulo) — no debe aparecer en el historial de sorteo.
    await seedLog("EVENT_RECEIVING_WALLET_CHANGED", { previousAddress: "0x1", newAddress: "0x2" }, new Date("2026-01-01T00:20:00.000Z"));

    const result = await repository.listByEvent(eventId);

    expect(result).toHaveLength(4);
    expect(result.map((r) => r.action)).toEqual(["DRAW_NO_WINNER", "DRAW_PROVIDER_ANOMALY", "DRAW_RPC_UNAVAILABLE", "DRAW_COMPLETED"]);

    const serialized = JSON.stringify(result);
    expect(serialized).not.toContain("admin-interno-secreto");
    expect(serialized).not.toContain("203.0.113.99");
    expect(serialized).not.toContain("Mozilla/5.0 dato interno");

    expect(result[0].detail).toEqual({ blockNumber: "111", blockHash: "0xaaa", computedNumber: "05", sha256Hash: "hash1" });
    expect(result[1].detail).toEqual({ ankrSummary: "bloque 111, hash=0xaaa", chainstackSummary: "bloque 111, hash=0xbbb" });
    expect(result[2].detail).toEqual({});
    expect(result[3].detail).toEqual({ winningNumber: "07", blockNumber: "222", blockHash: "0xccc", sha256Hash: "hash2" });
  });

  it("MANUAL_DRAW_RECORDED nunca expone enteredByUserId/actorUserId aunque estuviera en metadata", async () => {
    await seedLog("MANUAL_DRAW_RECORDED", {
      winningNumber: "09", lotteryName: "Lotería Nacional", officialUrl: "https://x.example/r", screenshotUrl: null,
      enteredByUserId: "admin-que-no-debe-verse",
    }, new Date("2026-02-01T00:00:00.000Z"));

    const result = await repository.listByEvent(eventId);
    const manualEntry = result.find((r) => r.action === "MANUAL_DRAW_RECORDED")!;

    expect(manualEntry.detail).not.toHaveProperty("enteredByUserId");
    expect(JSON.stringify(manualEntry)).not.toContain("admin-que-no-debe-verse");
  });
});
