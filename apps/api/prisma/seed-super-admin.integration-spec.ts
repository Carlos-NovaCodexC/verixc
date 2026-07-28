import { PrismaClient } from "@prisma/client";
import { seedSuperAdmin } from "./seed-super-admin";

describe("seedSuperAdmin (integración)", () => {
  const prisma = new PrismaClient();
  const email = "seed-test-super-admin@verixc.local";

  afterAll(async () => {
    await prisma.user.deleteMany({ where: { email } });
    await prisma.$disconnect();
  });

  it("crea un Super Admin con mustChangePassword=true y totpEnabled=false", async () => {
    const result = await seedSuperAdmin(prisma, email);
    expect(result.temporaryPassword.length).toBeGreaterThanOrEqual(16);

    const created = await prisma.user.findUnique({ where: { id: result.id } });
    expect(created?.role).toBe("SUPER_ADMIN");
    expect(created?.mustChangePassword).toBe(true);
    expect(created?.totpEnabled).toBe(false);
  });

  it("rechaza si el email ya existe", async () => {
    await expect(seedSuperAdmin(prisma, email)).rejects.toThrow("ya existe un usuario");
  });
});
