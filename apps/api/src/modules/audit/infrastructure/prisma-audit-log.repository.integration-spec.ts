import { PrismaService } from "../../../core/prisma/prisma.service";
import { PrismaAuditLogRepository } from "./prisma-audit-log.repository";

describe("PrismaAuditLogRepository (integración)", () => {
  let prisma: PrismaService;
  let repository: PrismaAuditLogRepository;

  beforeAll(async () => {
    prisma = new PrismaService();
    await prisma.$connect();
    repository = new PrismaAuditLogRepository(prisma);
  });

  afterAll(async () => {
    await prisma.auditLog.deleteMany({ where: { entityType: "TestEntity" } });
    await prisma.$disconnect();
  });

  it("registra y luego encuentra la entrada por entidad", async () => {
    await repository.record({
      actorUserId: null,
      action: "TEST_EVENT",
      entityType: "TestEntity",
      entityId: "entity-1",
    });

    const found = await repository.findByEntity("TestEntity", "entity-1");
    expect(found).toHaveLength(1);
    expect(found[0].action).toBe("TEST_EVENT");
  });

  it("no expone métodos de actualización o borrado (append-only)", () => {
    expect((repository as unknown as { update?: unknown }).update).toBeUndefined();
    expect((repository as unknown as { delete?: unknown }).delete).toBeUndefined();
  });
});
