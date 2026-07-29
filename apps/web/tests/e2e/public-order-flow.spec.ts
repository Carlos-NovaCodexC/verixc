import { execSync } from "child_process";
import path from "path";
import { fileURLToPath } from "url";
import { expect, test } from "@playwright/test";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "../../../..");

function seedPublicOrderFixture(): { campaignId: string; eventId: string } {
  const output = execSync("pnpm --filter api exec ts-node prisma/seed-public-order-fixture.ts", {
    cwd: REPO_ROOT,
    encoding: "utf-8",
  });
  const match = output.match(/campaignId=(\S+) eventId=(\S+)/);
  if (!match) throw new Error("no se pudo extraer campaignId/eventId del fixture");
  return { campaignId: match[1], eventId: match[2] };
}

test("camino dorado público: elegir números, completar el formulario, y crear la orden", async ({ page }) => {
  const { eventId } = seedPublicOrderFixture();

  await page.goto("/participar");
  await expect(page.getByText(/campañas activas/i)).toBeVisible();

  // PublicEventScreen solo usa el segmento :eventId de la URL para pedir los
  // datos del evento — :campaignId es puramente informativo para el
  // breadcrumb visual, así que navegar directo con un valor de relleno no
  // rompe la pantalla y evita depender del orden exacto del listado del
  // catálogo (que puede tener más campañas de corridas anteriores).
  await page.goto(`/participar/x/${eventId}`);
  await expect(page.getByText("Evento e2e público")).toBeVisible();

  await page.getByLabel(/^número$/i).fill("5");
  await page.getByRole("button", { name: /agregar/i }).click();
  await page.getByLabel(/^número$/i).fill("12");
  await page.getByRole("button", { name: /agregar/i }).click();

  await expect(page.getByText("05")).toBeVisible();
  await expect(page.getByText("12")).toBeVisible();

  await page.getByLabel(/nombre público/i).fill("Participante E2E");
  await page.getByLabel(/whatsapp/i).fill("+50688887777");

  // El botón permanece deshabilitado hasta que Turnstile resuelve y llama al
  // callback con un token — con la site key de prueba, se resuelve solo, sin
  // interacción del usuario.
  await expect(page.getByRole("button", { name: /crear orden/i })).toBeEnabled({ timeout: 15_000 });
  await page.getByRole("button", { name: /crear orden/i }).click();

  await expect(page).toHaveURL(/\/ordenes\/.+/);
  await expect(page.getByText(/Reservada/)).toBeVisible();
});
