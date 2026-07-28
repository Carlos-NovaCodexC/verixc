import { PrismaService } from "../../../core/prisma/prisma.service";
import { PrismaStepUpTokenRepository } from "./prisma-step-up-token.repository";

describe("PrismaStepUpTokenRepository (integración)", () => {
  let prisma: PrismaService;
  let repository: PrismaStepUpTokenRepository;
  let userId: string;

  beforeAll(async () => {
    prisma = new PrismaService();
    await prisma.$connect();
    repository = new PrismaStepUpTokenRepository(prisma);
    const user = await prisma.user.create({
      data: { email: "step-up-test@verixc.local", passwordHash: "x", role: "SUPER_ADMIN" },
    });
    userId = user.id;
  });

  afterAll(async () => {
    await prisma.stepUpToken.deleteMany({ where: { userId } });
    await prisma.user.delete({ where: { id: userId } });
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
});
