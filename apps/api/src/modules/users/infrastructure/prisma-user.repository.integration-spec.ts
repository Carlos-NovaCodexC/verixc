import { Role } from "@verixc/shared";
import { PrismaService } from "../../../core/prisma/prisma.service";
import { PrismaUserRepository } from "./prisma-user.repository";

describe("PrismaUserRepository (integración)", () => {
  let prisma: PrismaService;
  let repository: PrismaUserRepository;
  let userId: string;

  beforeAll(async () => {
    prisma = new PrismaService();
    await prisma.$connect();
    repository = new PrismaUserRepository(prisma);
  });

  afterAll(async () => {
    if (userId) await prisma.user.delete({ where: { id: userId } });
    await prisma.$disconnect();
  });

  it("crea, encuentra por email/id, lista por rol y actualiza", async () => {
    const created = await repository.create({
      email: "operador-repo-test@verixc.local",
      passwordHash: "hash",
      role: Role.OPERATOR,
    });
    userId = created.id;
    expect(created.isActive).toBe(true);
    expect(created.totpEnabled).toBe(false);

    expect((await repository.findByEmail("operador-repo-test@verixc.local"))?.id).toBe(userId);
    expect((await repository.findById(userId))?.id).toBe(userId);

    const operators = await repository.listByRole(Role.OPERATOR);
    expect(operators.some((u) => u.id === userId)).toBe(true);

    const updated = await repository.update(userId, { isActive: false });
    expect(updated.isActive).toBe(false);
  });
});
