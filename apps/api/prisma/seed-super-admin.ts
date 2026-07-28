import { PrismaClient } from "@prisma/client";
import { PasswordHasher } from "../src/shared/security/password-hasher";
import { generateTemporaryPassword } from "../src/shared/security/generate-temporary-password";

export async function seedSuperAdmin(
  prisma: PrismaClient,
  email: string,
): Promise<{ id: string; temporaryPassword: string }> {
  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing) throw new Error(`ya existe un usuario con email ${email}`);

  const hasher = new PasswordHasher();
  const temporaryPassword = generateTemporaryPassword();
  const passwordHash = await hasher.hash(temporaryPassword);

  const superAdmin = await prisma.user.create({
    data: { email, passwordHash, role: "SUPER_ADMIN", mustChangePassword: true },
  });

  return { id: superAdmin.id, temporaryPassword };
}

async function main() {
  const email = process.env.SEED_SUPER_ADMIN_EMAIL;
  if (!email) {
    console.error("Falta SEED_SUPER_ADMIN_EMAIL en el entorno");
    process.exit(1);
  }

  const prisma = new PrismaClient();
  try {
    const result = await seedSuperAdmin(prisma, email);
    console.log("Super Admin creado:");
    console.log(`  id: ${result.id}`);
    console.log(`  email: ${email}`);
    console.log(`  contraseña temporal (guárdala, no se muestra de nuevo): ${result.temporaryPassword}`);
  } finally {
    await prisma.$disconnect();
  }
}

if (require.main === module) {
  main();
}
