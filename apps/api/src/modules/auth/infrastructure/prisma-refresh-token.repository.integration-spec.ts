import { PrismaService } from "../../../core/prisma/prisma.service";
import { PrismaRefreshTokenRepository } from "./prisma-refresh-token.repository";

describe("PrismaRefreshTokenRepository (integración)", () => {
  let prisma: PrismaService;
  let repository: PrismaRefreshTokenRepository;
  let userId: string;

  beforeAll(async () => {
    prisma = new PrismaService();
    await prisma.$connect();
    repository = new PrismaRefreshTokenRepository(prisma);
    const user = await prisma.user.create({
      data: { email: "refresh-token-test@verixc.local", passwordHash: "x", role: "OPERATOR" },
    });
    userId = user.id;
  });

  afterAll(async () => {
    await prisma.refreshToken.deleteMany({ where: { userId } });
    await prisma.user.delete({ where: { id: userId } });
    await prisma.$disconnect();
  });

  it("crea, encuentra por hash, revoca, y revoca todos los de un usuario", async () => {
    const created = await repository.create({
      userId,
      tokenHash: "hash-1",
      expiresAt: new Date(Date.now() + 60_000),
    });
    expect(created.revokedAt).toBeNull();

    const found = await repository.findByTokenHash("hash-1");
    expect(found?.id).toBe(created.id);

    await repository.revoke(created.id);
    const afterRevoke = await repository.findByTokenHash("hash-1");
    expect(afterRevoke?.revokedAt).not.toBeNull();

    const second = await repository.create({
      userId,
      tokenHash: "hash-2",
      expiresAt: new Date(Date.now() + 60_000),
    });
    await repository.revokeAllForUser(userId);
    const afterRevokeAll = await repository.findByTokenHash("hash-2");
    expect(afterRevokeAll?.id).toBe(second.id);
    expect(afterRevokeAll?.revokedAt).not.toBeNull();
  });
});
