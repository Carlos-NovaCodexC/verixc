import { PrismaService } from "./prisma.service";

describe("PrismaService (integración)", () => {
  let prisma: PrismaService;

  beforeAll(async () => {
    prisma = new PrismaService();
    await prisma.$connect();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("conecta y puede consultar la tabla User", async () => {
    const count = await prisma.user.count();
    expect(typeof count).toBe("number");
  });
});
