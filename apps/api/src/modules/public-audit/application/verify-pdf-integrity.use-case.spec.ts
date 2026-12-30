import { BadRequestException } from "@nestjs/common";
import { createHash } from "crypto";
import { EventAuditReportRepository } from "../domain/event-audit-report.repository";
import { PublicAuditDataRepository } from "../domain/public-audit-data.repository";
import { VerifyPdfIntegrityUseCase } from "./verify-pdf-integrity.use-case";

const matchingBuffer = Buffer.from("%PDF-1.4 contenido real del documento oficial");
const matchingHash = createHash("sha256").update(matchingBuffer).digest("hex");

const matchingReport = {
  id: "report-1", eventId: "event-1", pdfPath: "/uploads/events/event-1/audit-reports/x.pdf",
  pdfSha256: matchingHash, participantCount: 4, generatedAt: new Date("2026-11-01T00:00:00.000Z"),
};

const matchingEvent = {
  id: "event-1", campaignId: "campaign-1", campaignName: "Campaña X", eventName: "Evento X",
  eventDate: new Date(), salesCutoffMinutes: 0, selectionMethod: "BLOCKCHAIN" as const,
  currency: "USDT_BEP20", numberPrice: 1, digitCount: 2, drawRuleVersion: 1,
};

function makeDeps() {
  const eventAuditReportRepository = {
    findByPdfSha256: jest.fn(),
    findByEventId: jest.fn(), create: jest.fn(),
  } as unknown as jest.Mocked<EventAuditReportRepository>;
  const publicAuditDataRepository = {
    findEventForAudit: jest.fn(),
  } as unknown as jest.Mocked<PublicAuditDataRepository>;
  return { eventAuditReportRepository, publicAuditDataRepository };
}

describe("VerifyPdfIntegrityUseCase", () => {
  it("rechaza un archivo vacío con BadRequestException, SIN calcular hash ni consultar el repositorio", async () => {
    const deps = makeDeps();
    const useCase = new VerifyPdfIntegrityUseCase(deps.eventAuditReportRepository, deps.publicAuditDataRepository);

    await expect(useCase.execute(Buffer.alloc(0))).rejects.toThrow(BadRequestException);
    expect(deps.eventAuditReportRepository.findByPdfSha256).not.toHaveBeenCalled();
  });

  it("coincide exacto: reporta authentic true con los datos del evento", async () => {
    const deps = makeDeps();
    deps.eventAuditReportRepository.findByPdfSha256.mockResolvedValue(matchingReport);
    deps.publicAuditDataRepository.findEventForAudit.mockResolvedValue(matchingEvent);
    const useCase = new VerifyPdfIntegrityUseCase(deps.eventAuditReportRepository, deps.publicAuditDataRepository);

    const result = await useCase.execute(matchingBuffer);

    expect(result).toEqual({
      authentic: true, eventId: "event-1", campaignName: "Campaña X", eventName: "Evento X",
      generatedAt: "2026-11-01T00:00:00.000Z", participantCount: 4,
    });
    expect(deps.eventAuditReportRepository.findByPdfSha256).toHaveBeenCalledWith(matchingHash);
  });

  it("un solo byte alterado respecto al PDF real: reporta authentic false", async () => {
    const deps = makeDeps();
    deps.eventAuditReportRepository.findByPdfSha256.mockResolvedValue(null);
    const tampered = Buffer.from(matchingBuffer);
    tampered[tampered.length - 1] = tampered[tampered.length - 1] ^ 0xff; // invierte el último byte
    const useCase = new VerifyPdfIntegrityUseCase(deps.eventAuditReportRepository, deps.publicAuditDataRepository);

    const result = await useCase.execute(tampered);

    expect(result).toEqual({ authentic: false });
  });

  it("un archivo completamente no relacionado: reporta authentic false", async () => {
    const deps = makeDeps();
    deps.eventAuditReportRepository.findByPdfSha256.mockResolvedValue(null);
    const useCase = new VerifyPdfIntegrityUseCase(deps.eventAuditReportRepository, deps.publicAuditDataRepository);

    const result = await useCase.execute(Buffer.from("cualquier otro contenido, jamás generado por este sistema"));

    expect(result).toEqual({ authentic: false });
  });
});
