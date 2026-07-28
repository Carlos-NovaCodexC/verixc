import { execSync } from "child_process";
import path from "path";
import { fileURLToPath } from "url";
import { expect, test } from "@playwright/test";
import { authenticator } from "otplib";

// apps/web es un paquete ESM ("type": "module" en package.json), por lo que
// Playwright carga este archivo como módulo ES y `__dirname` no existe;
// se reconstruye a partir de `import.meta.url`.
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "../../../..");

function seedSuperAdmin(email: string): string {
  const output = execSync(`SEED_SUPER_ADMIN_EMAIL=${email} pnpm --filter api exec ts-node prisma/seed-super-admin.ts`, {
    cwd: REPO_ROOT,
    encoding: "utf-8",
  });
  const match = output.match(/contraseña temporal.*:\s*(\S+)/);
  if (!match) throw new Error("no se pudo extraer la contraseña temporal del seed");
  return match[1];
}

test("camino dorado: login forzado → cambio de contraseña → enrolamiento 2FA → panel autenticado", async ({ page }) => {
  const email = `e2e-${Date.now()}@verixc.local`;
  const temporaryPassword = seedSuperAdmin(email);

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
  // El texto real es "Código manual: <SECRETO>". `replace(/[^A-Z0-9]/g, "")`
  // deja colarse la "C" mayúscula de "Código", corrompiendo el secreto con un
  // carácter espurio al inicio; se extrae en cambio lo que sigue a los dos
  // puntos, que es exactamente el secreto en base32.
  const secret = secretText!.split(":").pop()!.trim();
  const code = authenticator.generate(secret);
  await page.getByLabel(/código de 6 dígitos/i).fill(code);
  await page.getByRole("button", { name: /confirmar/i }).click();

  await expect(page.getByText(/guarda tus códigos de respaldo/i)).toBeVisible();
  await page.getByRole("button", { name: /ya guardé mis códigos/i }).click();

  await expect(page).toHaveURL(/\/$/);
  // El texto "VERIXC" aparece dos veces en el panel autenticado: el link de
  // marca en AppShell y el saludo "Bienvenido a VERIXC..." de
  // DashboardPlaceholderScreen. getByText("VERIXC") es ambiguo (strict mode
  // violation); se apunta al link de marca, que es el indicador real de que
  // el AppShell autenticado se renderizó.
  await expect(page.getByRole("link", { name: "VERIXC" })).toBeVisible();
});
