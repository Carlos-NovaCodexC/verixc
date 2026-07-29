import { writeFileSync } from "fs";
import os from "os";
import path from "path";
import { expect, test } from "@playwright/test";
import { completeFirstLogin, seedSuperAdmin } from "./support/auth";

// PNG válido mínimo (1x1 px, 67 bytes) codificado en base64 — se decodifica
// a un archivo temporal en vez de versionar un fixture binario en el repo.
// Debe ser una imagen real (no solo un mimetype falso) porque el backend
// valida vía sharp.
const MINIMAL_PNG_BASE64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";

test("camino dorado: crear campaña con imagen, crear evento, y verlo en el detalle", async ({ page }) => {
  const email = `e2e-campaigns-${Date.now()}@verixc.local`;
  const temporaryPassword = seedSuperAdmin(email);
  await completeFirstLogin(page, email, temporaryPassword);

  const imagePath = path.join(os.tmpdir(), `verixc-e2e-${Date.now()}.png`);
  writeFileSync(imagePath, Buffer.from(MINIMAL_PNG_BASE64, "base64"));

  await page.getByRole("link", { name: "Campañas" }).click();
  await expect(page).toHaveURL(/\/campaigns$/);

  await page.getByRole("link", { name: "Crear campaña" }).click();
  await expect(page).toHaveURL(/\/campaigns\/new$/);

  const campaignName = `Festival E2E ${Date.now()}`;
  await page.getByLabel("Nombre").fill(campaignName);
  await page.getByLabel("Descripción").fill("Campaña creada por el test e2e del camino dorado.");
  await page.getByLabel("Reglas").fill("Reglas de prueba para el camino dorado.");
  await page.getByLabel("Imagen").setInputFiles(imagePath);
  await page.getByRole("button", { name: /guardar/i }).click();

  await expect(page).toHaveURL(/\/campaigns\/[^/]+$/);
  await expect(page.getByRole("heading", { name: campaignName })).toBeVisible();
  await expect(page.getByRole("img", { name: campaignName })).toBeVisible();

  await page.getByRole("link", { name: "Crear evento" }).click();
  await expect(page).toHaveURL(/\/campaigns\/[^/]+\/events\/new$/);

  const eventName = `Sorteo E2E ${Date.now()}`;
  await page.getByLabel("Nombre").fill(eventName);
  await page.getByLabel("Premio").fill("100 USDT");
  await page.getByLabel("Fecha").fill("2026-12-01");
  await page.getByLabel("Hora").fill("20:00");
  await page.getByLabel("Máximo de compradores por número").selectOption("5");
  await page.getByRole("button", { name: /guardar/i }).click();

  await expect(page).toHaveURL(/\/campaigns\/[^/]+$/);
  await expect(page.getByText(eventName)).toBeVisible();
});

test("crear evento: teclear la fecha y hora dígito por dígito (como un usuario real) permite guardar", async ({ page }) => {
  const email = `e2e-eventdate-${Date.now()}@verixc.local`;
  const temporaryPassword = seedSuperAdmin(email);
  await completeFirstLogin(page, email, temporaryPassword);

  await page.getByRole("link", { name: "Campañas" }).click();
  await page.getByRole("link", { name: "Crear campaña" }).click();
  const campaignName = `Campaña fecha e2e ${Date.now()}`;
  await page.getByLabel("Nombre").fill(campaignName);
  await page.getByLabel("Descripción").fill("Campaña para probar el bug de fecha/hora tecleada.");
  await page.getByLabel("Reglas").fill("Reglas de prueba.");
  await page.getByRole("button", { name: /guardar/i }).click();
  await expect(page).toHaveURL(/\/campaigns\/[^/]+$/);

  await page.getByRole("link", { name: "Crear evento" }).click();
  await expect(page).toHaveURL(/\/campaigns\/[^/]+\/events\/new$/);

  const eventName = `Evento fecha e2e ${Date.now()}`;
  await page.getByLabel("Nombre").fill(eventName);
  await page.getByLabel("Premio").fill("10 USDT");

  // Simula lo que hace un usuario real: hacer clic en cada campo y teclear
  // dígito por dígito, en vez de usar page.fill() (que asigna el valor de
  // golpe vía CDP y nunca reproduce el bug real que motivó este test — ver
  // el comentario de root cause en EventFormScreen.tsx). Con el datetime-local
  // combinado original, esta misma secuencia dejaba el campo "hora" vacío
  // porque el foco nunca avanzaba del año a la hora; con Fecha y Hora
  // separados, cada campo tiene sus propios segmentos y no hay adónde
  // "fugarse" los dígitos de uno al otro.
  await page.getByLabel("Fecha").click();
  await page.keyboard.type("01122026"); // día=01, mes=12, año=2026

  await page.getByLabel("Hora").click();
  await page.keyboard.type("0800p"); // hora=08, minutos=00, p.m.

  await page.getByRole("button", { name: /guardar/i }).click();

  await expect(page).toHaveURL(/\/campaigns\/[^/]+$/);
  await expect(page.getByText(eventName)).toBeVisible();
});
