import { NotFoundException } from "@nestjs/common";
import { EventAuditReportRepository } from "../domain/event-audit-report.repository";
import { PublicAuditDataRepository } from "../domain/public-audit-data.repository";
import { LocalAuditPdfStorageService } from "../infrastructure/local-audit-pdf-storage.service";
import { GetOrGenerateEventAuditReportUseCase } from "./get-or-generate-event-audit-report.use-case";

const baseEventForAudit = {
  id: "event-1", campaignId: "campaign-1", campaignName: "Campaña X", eventName: "Evento X",
  eventDate: new Date("2026-12-01T20:00:00.000Z"), salesCutoffMinutes: 120, selectionMethod: "BLOCKCHAIN" as const,
  currency: "USDT_BEP20", numberPrice: 1, digitCount: 2,
};

const existingReport = {
  id: "report-1", eventId: "event-1", pdfPath: "/uploads/events/event-1/audit-reports/x.pdf",
  pdfSha256: "a".repeat(64), participantCount: 2, generatedAt: new Date("2026-11-01T00:00:00.000Z"),
};

function makeDeps() {
  const eventAuditReportRepository = {
    findByEventId: jest.fn().mockResolvedValue(null),
    findByPdfSha256: jest.fn(),
    create: jest.fn().mockResolvedValue(existingReport),
  } as unknown as jest.Mocked<EventAuditReportRepository>;
  const publicAuditDataRepository = {
    findEventForAudit: jest.fn().mockResolvedValue(baseEventForAudit),
    listApprovedParticipantsBeforeCutoff: jest.fn().mockResolvedValue([{ publicName: "Ana", numbers: [7] }]),
  } as unknown as jest.Mocked<PublicAuditDataRepository>;
  const pdfStorage = {
    saveAuditPdf: jest.fn().mockResolvedValue("/uploads/events/event-1/audit-reports/x.pdf"),
  } as unknown as jest.Mocked<LocalAuditPdfStorageService>;
  return { eventAuditReportRepository, publicAuditDataRepository, pdfStorage };
}

describe("GetOrGenerateEventAuditReportUseCase", () => {
  it("lanza NotFoundException si el evento no existe", async () => {
    const deps = makeDeps();
    deps.publicAuditDataRepository.findEventForAudit.mockResolvedValue(null);
    const useCase = new GetOrGenerateEventAuditReportUseCase(deps.eventAuditReportRepository, deps.publicAuditDataRepository, deps.pdfStorage);

    await expect(useCase.execute("no-existe")).rejects.toThrow(NotFoundException);
  });

  it("devuelve pendiente_cierre_ventas si el cierre de ventas todavía no llega, sin generar nada", async () => {
    const deps = makeDeps();
    deps.publicAuditDataRepository.findEventForAudit.mockResolvedValue({
      ...baseEventForAudit, eventDate: new Date(Date.now() + 3 * 60 * 60_000), salesCutoffMinutes: 120,
    });
    const useCase = new GetOrGenerateEventAuditReportUseCase(deps.eventAuditReportRepository, deps.publicAuditDataRepository, deps.pdfStorage);

    const result = await useCase.execute("event-1");

    expect(result).toEqual({ status: "pendiente_cierre_ventas" });
    expect(deps.eventAuditReportRepository.create).not.toHaveBeenCalled();
  });

  it("si ya existe un reporte, lo devuelve sin regenerar", async () => {
    const deps = makeDeps();
    deps.publicAuditDataRepository.findEventForAudit.mockResolvedValue({
      ...baseEventForAudit, eventDate: new Date(Date.now() - 60_000), salesCutoffMinutes: 0,
    });
    deps.eventAuditReportRepository.findByEventId.mockResolvedValue(existingReport);
    const useCase = new GetOrGenerateEventAuditReportUseCase(deps.eventAuditReportRepository, deps.publicAuditDataRepository, deps.pdfStorage);

    const result = await useCase.execute("event-1");

    expect(result).toEqual({ status: "disponible", report: existingReport });
    expect(deps.pdfStorage.saveAuditPdf).not.toHaveBeenCalled();
    expect(deps.eventAuditReportRepository.create).not.toHaveBeenCalled();
  });

  it("tras el cierre de ventas sin reporte previo, genera el PDF, lo guarda, calcula el SHA256 real y lo persiste", async () => {
    const deps = makeDeps();
    deps.publicAuditDataRepository.findEventForAudit.mockResolvedValue({
      ...baseEventForAudit, eventDate: new Date(Date.now() - 60_000), salesCutoffMinutes: 0,
    });
    const useCase = new GetOrGenerateEventAuditReportUseCase(deps.eventAuditReportRepository, deps.publicAuditDataRepository, deps.pdfStorage);

    const result = await useCase.execute("event-1");

    expect(deps.publicAuditDataRepository.listApprovedParticipantsBeforeCutoff).toHaveBeenCalledWith(
      "event-1", expect.any(Date),
    );
    expect(deps.pdfStorage.saveAuditPdf).toHaveBeenCalledWith("event-1", expect.any(Buffer));
    expect(deps.eventAuditReportRepository.create).toHaveBeenCalledWith(
      expect.objectContaining({ eventId: "event-1", participantCount: 1, pdfPath: "/uploads/events/event-1/audit-reports/x.pdf" }),
    );
    const createCall = deps.eventAuditReportRepository.create.mock.calls[0][0];
    expect(createCall.pdfSha256).toMatch(/^[0-9a-f]{64}$/);
    expect(result).toEqual({ status: "disponible", report: existingReport });
  });

  it("si dos llamadas casi simultáneas intentan generar, la segunda captura el conflicto de unicidad y relee el reporte ya creado por la primera", async () => {
    const deps = makeDeps();
    deps.publicAuditDataRepository.findEventForAudit.mockResolvedValue({
      ...baseEventForAudit, eventDate: new Date(Date.now() - 60_000), salesCutoffMinutes: 0,
    });
    deps.eventAuditReportRepository.create.mockRejectedValueOnce(new Error("Unique constraint failed on the fields: (`eventId`)"));
    deps.eventAuditReportRepository.findByEventId
      .mockResolvedValueOnce(null) // primera lectura: no existe todavía
      .mockResolvedValueOnce(existingReport); // segunda lectura, tras el conflicto: la otra llamada ya lo creó
    const useCase = new GetOrGenerateEventAuditReportUseCase(deps.eventAuditReportRepository, deps.publicAuditDataRepository, deps.pdfStorage);

    const result = await useCase.execute("event-1");

    expect(result).toEqual({ status: "disponible", report: existingReport });
  });
});
