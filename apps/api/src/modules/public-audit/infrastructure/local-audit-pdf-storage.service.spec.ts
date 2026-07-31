import { readFile, rm } from "fs/promises";
import { join } from "path";
import { LocalAuditPdfStorageService } from "./local-audit-pdf-storage.service";

describe("LocalAuditPdfStorageService", () => {
  const service = new LocalAuditPdfStorageService();
  const eventId = "test-event-storage-id";

  afterAll(async () => {
    await rm(join(process.cwd(), process.env.UPLOADS_DIR ?? "uploads", "events", eventId), { recursive: true, force: true });
  });

  it("escribe el buffer a disco y devuelve una ruta pública con el patrón esperado", async () => {
    const buffer = Buffer.from("%PDF-1.4 contenido de prueba");

    const path = await service.saveAuditPdf(eventId, buffer);

    expect(path).toMatch(new RegExp(`^/uploads/events/${eventId}/audit-reports/[0-9a-f-]+\\.pdf$`));
    const filename = path.split("/").pop()!;
    const written = await readFile(
      join(process.cwd(), process.env.UPLOADS_DIR ?? "uploads", "events", eventId, "audit-reports", filename),
    );
    expect(written.equals(buffer)).toBe(true);
  });
});
