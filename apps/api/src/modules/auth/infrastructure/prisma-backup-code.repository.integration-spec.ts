import { PrismaService } from "../../../core/prisma/prisma.service";
import { PrismaBackupCodeRepository } from "./prisma-backup-code.repository";

describe("PrismaBackupCodeRepository (integración)", () => {
  let prisma: PrismaService;
  let repository: PrismaBackupCodeRepository;
  let userId: string;

  beforeAll(async () => {
    prisma = new PrismaService();
    await prisma.$connect();
    repository = new PrismaBackupCodeRepository(prisma);
    const user = await prisma.user.create({
      data: { email: "backup-code-test@verixc.local", passwordHash: "x", role: "OPERATOR" },
    });
    userId = user.id;
  });

  afterAll(async () => {
    await prisma.backupCode.deleteMany({ where: { userId } });
    await prisma.user.delete({ where: { id: userId } });
    await prisma.$disconnect();
  });

  it("crea varios códigos, los lista como no usados, y marca uno como usado", async () => {
    await repository.createMany(userId, ["hash-1", "hash-2"]);
    const unused = await repository.findUnusedByUser(userId);
    expect(unused).toHaveLength(2);

    await repository.markUsed(unused[0].id);
    const stillUnused = await repository.findUnusedByUser(userId);
    expect(stillUnused).toHaveLength(1);
  });
});
