import { PrismaService } from "../../../core/prisma/prisma.service";
import { PrismaStepUpTokenRepository } from "./prisma-step-up-token.repository";

describe("PrismaStepUpTokenRepository (integración)", () => {
  let prisma: PrismaService;
  let repository: PrismaStepUpTokenRepository;
  let userId: string;
  let otherUserId: string;

  beforeAll(async () => {
    prisma = new PrismaService();
    await prisma.$connect();
    repository = new PrismaStepUpTokenRepository(prisma);
    const user = await prisma.user.create({
      data: { email: "step-up-test@verixc.local", passwordHash: "x", role: "SUPER_ADMIN" },
    });
    userId = user.id;
    const otherUser = await prisma.user.create({
      data: { email: "step-up-test-other@verixc.local", passwordHash: "x", role: "SUPER_ADMIN" },
    });
    otherUserId = otherUser.id;
  });

  afterAll(async () => {
    await prisma.stepUpToken.deleteMany({ where: { userId: { in: [userId, otherUserId] } } });
    await prisma.user.deleteMany({ where: { id: { in: [userId, otherUserId] } } });
    await prisma.$disconnect();
  });

  it("crea, encuentra por hash y marca como usado", async () => {
    const created = await repository.create({
      userId,
      tokenHash: "step-up-hash-1",
      expiresAt: new Date(Date.now() + 120_000),
    });
    expect(created.usedAt).toBeNull();

    await repository.markUsed(created.id);
    const found = await repository.findByTokenHash("step-up-hash-1");
    expect(found?.usedAt).not.toBeNull();
  });

  describe("markUsedIfUnused", () => {
    it("marca como usado y devuelve true para un token válido no usado", async () => {
      await repository.create({
        userId,
        tokenHash: "step-up-hash-cas-valid",
        expiresAt: new Date(Date.now() + 120_000),
      });

      const result = await repository.markUsedIfUnused("step-up-hash-cas-valid", userId);

      expect(result).toBe(true);
      const found = await repository.findByTokenHash("step-up-hash-cas-valid");
      expect(found?.usedAt).not.toBeNull();
    });

    it("devuelve false para un token ya usado", async () => {
      const created = await repository.create({
        userId,
        tokenHash: "step-up-hash-cas-used",
        expiresAt: new Date(Date.now() + 120_000),
      });
      await repository.markUsed(created.id);

      const result = await repository.markUsedIfUnused("step-up-hash-cas-used", userId);

      expect(result).toBe(false);
    });

    it("devuelve false para un token inexistente", async () => {
      const result = await repository.markUsedIfUnused("step-up-hash-cas-nonexistent", userId);

      expect(result).toBe(false);
    });

    it("devuelve false para un token expirado no usado", async () => {
      await repository.create({
        userId,
        tokenHash: "step-up-hash-cas-expired",
        expiresAt: new Date(Date.now() - 1_000),
      });

      const result = await repository.markUsedIfUnused("step-up-hash-cas-expired", userId);

      expect(result).toBe(false);
    });

    it("devuelve false y no marca el token si pertenece a otro usuario", async () => {
      await repository.create({
        userId,
        tokenHash: "step-up-hash-cas-otro-usuario",
        expiresAt: new Date(Date.now() + 120_000),
      });

      const result = await repository.markUsedIfUnused("step-up-hash-cas-otro-usuario", otherUserId);

      expect(result).toBe(false);
      const found = await repository.findByTokenHash("step-up-hash-cas-otro-usuario");
      expect(found?.usedAt).toBeNull();
    });
  });
});
