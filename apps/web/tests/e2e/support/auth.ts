import { execSync } from "child_process";
import path from "path";
import { fileURLToPath } from "url";
import { expect, Page } from "@playwright/test";
import { authenticator } from "otplib";

// apps/web es un paquete ESM ("type": "module" en package.json), por lo que
// Playwright carga este archivo como módulo ES y `__dirname` no existe;
// se reconstruye a partir de `import.meta.url`.
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "../../../../..");

export function seedSuperAdmin(email: string): string {
  const output = execSync(`SEED_SUPER_ADMIN_EMAIL=${email} pnpm --filter api exec ts-node prisma/seed-super-admin.ts`, {
    cwd: REPO_ROOT,
    encoding: "utf-8",
  });
  const match = output.match(/contraseña temporal.*:\s*(\S+)/);
  if (!match) throw new Error("no se pudo extraer la contraseña temporal del seed");
  return match[1];
}

export async function completeFirstLogin(page: Page, email: string, temporaryPassword: string): Promise<string> {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Contraseña").fill(temporaryPassword);
  await page.getByRole("button", { name: /ingresar/i }).click();

  await expect(page).toHaveURL(/\/change-password/);
  await page.getByLabel("Nueva contraseña").fill("unaContraseñaE2ESegura2026");
  await page.getByLabel("Confirmar contraseña").fill("unaContraseñaE2ESegura2026");
  await page.getByRole("button", { name: /continuar/i }).click();

  await expect(page).toHaveURL(/\/2fa\/enroll/);
  const secretText = await page.getByText(/código manual/i).textContent();
  // Ver la nota equivalente en auth-flow.spec.ts: se extrae lo que sigue a
  // los dos puntos para no arrastrar la "C" mayúscula de "Código".
  const secret = secretText!.split(":").pop()!.trim();
  const code = authenticator.generate(secret);
  await page.getByLabel(/código de 6 dígitos/i).fill(code);
  await page.getByRole("button", { name: /confirmar/i }).click();

  await expect(page.getByText(/guarda tus códigos de respaldo/i)).toBeVisible();
  await page.getByRole("button", { name: /ya guardé mis códigos/i }).click();

  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole("link", { name: "VERIXC" })).toBeVisible();
  return secret;
}
