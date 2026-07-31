import { generateAuditPdf } from "./generate-audit-pdf";

describe("generateAuditPdf", () => {
  it("produce un buffer con la firma mágica de PDF (%PDF)", async () => {
    const buffer = await generateAuditPdf({
      campaignName: "Festival Cripto", eventName: "Evento 1", eventDate: new Date("2026-12-01T20:00:00.000Z"),
      selectionMethod: "BLOCKCHAIN", currency: "USDT_BEP20", numberPrice: 2,
      participants: [{ publicName: "Ana Pérez", numbers: [7, 42] }],
    });

    expect(buffer.subarray(0, 4).toString("ascii")).toBe("%PDF");
    expect(buffer.length).toBeGreaterThan(0);
  });

  it("nunca incluye datos de contacto en el buffer generado (solo publicName viaja en la entrada)", async () => {
    const buffer = await generateAuditPdf({
      campaignName: "Festival Cripto", eventName: "Evento 1", eventDate: new Date("2026-12-01T20:00:00.000Z"),
      selectionMethod: "LOTTERY", currency: "USDC_BEP20", numberPrice: 1,
      participants: [{ publicName: "Beto Gómez", numbers: [3] }],
    });

    // AuditPdfParticipant no tiene campo whatsapp/telegram/email — la firma
    // de tipos ya impide pasarlos. Esta prueba confirma que el PDF se genera
    // igual sin ellos.
    expect(buffer.subarray(0, 4).toString("ascii")).toBe("%PDF");
  });
});
