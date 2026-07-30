import { execSync } from "child_process";
import path from "path";
import { fileURLToPath } from "url";
import { expect, test } from "@playwright/test";
import { authenticator } from "otplib";
import { completeFirstLogin, seedSuperAdmin } from "./support/auth";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "../../../..");

function seedPaymentFixture(): { campaignId: string; walletEventId: string; orderAccessToken: string } {
  const output = execSync("pnpm --filter api exec ts-node prisma/seed-payment-fixture.ts", {
    cwd: REPO_ROOT,
    encoding: "utf-8",
  });
  const match = output.match(/campaignId=(\S+) walletEventId=(\S+) orderAccessToken=(\S+)/);
  if (!match) throw new Error("no se pudo extraer los ids del fixture de pagos");
  return { campaignId: match[1], walletEventId: match[2], orderAccessToken: match[3] };
}

test("wallet receptora: el flujo de step-up real permite configurarla en modo edición", async ({ page }) => {
  const email = `e2e-wallet-${Date.now()}@verixc.local`;
  const temporaryPassword = seedSuperAdmin(email);
  const totpSecret = await completeFirstLogin(page, email, temporaryPassword);

  const { campaignId, walletEventId } = seedPaymentFixture();
  // Navegación por clic (no page.goto directo): el refresh-token es una
  // cookie `secure: true` (correcto para producción, servida por Nginx con
  // SSL), así que el navegador la descarta en el dev stack local sobre HTTP
  // — una recarga completa de página pierde la sesión en memoria y Gate
  // rebota a /login. La navegación in-app (React Router) no recarga la
  // página, por lo que preserva la sesión ya autenticada. Mismo patrón que
  // el resto de la suite (ver campaigns-events.spec.ts).
  await page.getByRole("link", { name: "Campañas" }).click();
  await page.locator(`a[href="/campaigns/${campaignId}"]`).click();
  await page.locator(`a[href="/campaigns/${campaignId}/events/${walletEventId}/edit"]`).click();

  await expect(page.getByLabel(/wallet receptora/i)).toBeEnabled();
  await page.getByLabel(/wallet receptora/i).fill("0x55d398326f99059fF775485246999027B3197955");
  await page.getByRole("button", { name: /guardar wallet/i }).click();

  await expect(page.getByLabel(/código de autenticación/i)).toBeVisible();
  const code = authenticator.generate(totpSecret);
  await page.getByLabel(/código de autenticación/i).fill(code);
  await page.getByRole("button", { name: /confirmar/i }).click();

  await expect(page.getByText(/wallet actualizada correctamente/i)).toBeVisible();
  await expect(page.getByLabel(/código de autenticación/i)).not.toBeVisible();
});

test("envío de hash: el formulario dispara la request real y muestra el resultado (red interceptada)", async ({ page }) => {
  const { orderAccessToken } = seedPaymentFixture();
  // La orden real en Postgres nunca se toca (el POST se intercepta antes de
  // llegar al backend) — pero tras un envío exitoso, OrderConfirmationScreen
  // invalida y refresca GET /orders/:accessToken (sin sufijo /payment, así
  // que necesita su propio interceptor) para decidir qué estado mostrar. Sin
  // interceptarlo también, ese refetch golpea el backend real, que sigue
  // devolviendo RESERVADA, y la UI nunca refleja el resultado mockeado del
  // POST. `approved` simula, del lado del navegador, la persistencia
  // síncrona que el backend real hace dentro del mismo request POST.
  let approved = false;

  await page.route(`**/orders/${orderAccessToken}`, async (route) => {
    if (!approved) return route.continue();
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        id: "order-e2e", publicName: "Participante E2E", quantity: 1, totalValue: 2,
        currency: "USDT_BEP20", status: "APROBADA",
        expiresAt: new Date(Date.now() + 15 * 60_000).toISOString(), numbers: [],
      }),
    });
  });

  await page.route(`**/orders/${orderAccessToken}/payment`, async (route) => {
    if (route.request().method() !== "POST") return route.continue();
    approved = true;
    await route.fulfill({ status: 201, contentType: "application/json", body: JSON.stringify({ orderStatus: "APROBADA", outcome: "aprobado" }) });
  });

  await page.goto(`/ordenes/${orderAccessToken}`);
  await expect(page.getByLabel(/hash de la transacción/i)).toBeVisible();

  await page.getByLabel(/hash de la transacción/i).fill("0x" + "a".repeat(64));
  await page.getByRole("button", { name: /enviar comprobante/i }).click();

  await expect(page.getByText(/Aprobada/)).toBeVisible();
  await expect(page.getByLabel(/hash de la transacción/i)).not.toBeVisible();
});
