import { NotFoundException } from "@nestjs/common";
import { PublicAuditDataRepository } from "../domain/public-audit-data.repository";
import { DrawAttemptHistoryRepository } from "../domain/draw-attempt-history";
import { GetOrGenerateEventAuditReportUseCase } from "./get-or-generate-event-audit-report.use-case";
import { GetEventAuditDataUseCase } from "./get-event-audit-data.use-case";

const baseEventForAudit = {
  id: "event-1", campaignId: "campaign-1", campaignName: "Campaña X", eventName: "Evento X",
  eventDate: new Date("2026-12-01T20:00:00.000Z"), salesCutoffMinutes: 120, selectionMethod: "BLOCKCHAIN" as const,
  currency: "USDT_BEP20", numberPrice: 1, digitCount: 2,
};

function makeDeps() {
  const publicAuditDataRepository = {
    findEventForAudit: jest.fn().mockResolvedValue(baseEventForAudit),
    countApprovedParticipantsLive: jest.fn().mockResolvedValue(5),
    findDrawResult: jest.fn().mockResolvedValue(null),
    findWinner: jest.fn().mockResolvedValue(null),
    findPrizeDelivery: jest.fn(),
    listReceivingWallets: jest.fn().mockResolvedValue([]),
  } as unknown as jest.Mocked<PublicAuditDataRepository>;
  const drawAttemptHistoryRepository = {
    listByEvent: jest.fn().mockResolvedValue([]),
  } as unknown as jest.Mocked<DrawAttemptHistoryRepository>;
  const getOrGenerateReport = {
    execute: jest.fn().mockResolvedValue({ status: "pendiente_cierre_ventas" }),
  } as unknown as jest.Mocked<GetOrGenerateEventAuditReportUseCase>;
  return { publicAuditDataRepository, drawAttemptHistoryRepository, getOrGenerateReport };
}

describe("GetEventAuditDataUseCase", () => {
  it("lanza NotFoundException si el evento no existe", async () => {
    const deps = makeDeps();
    deps.publicAuditDataRepository.findEventForAudit.mockResolvedValue(null);
    const useCase = new GetEventAuditDataUseCase(deps.publicAuditDataRepository, deps.drawAttemptHistoryRepository, deps.getOrGenerateReport as unknown as GetOrGenerateEventAuditReportUseCase);

    await expect(useCase.execute("no-existe")).rejects.toThrow(NotFoundException);
  });

  it("agrega todos los datos cuando no hay sorteo ni ganador ni entrega todavía", async () => {
    const deps = makeDeps();
    const useCase = new GetEventAuditDataUseCase(deps.publicAuditDataRepository, deps.drawAttemptHistoryRepository, deps.getOrGenerateReport as unknown as GetOrGenerateEventAuditReportUseCase);

    const result = await useCase.execute("event-1");

    expect(result).toEqual({
      eventId: "event-1", campaignId: "campaign-1", campaignName: "Campaña X", eventName: "Evento X",
      eventDate: "2026-12-01T20:00:00.000Z", selectionMethod: "BLOCKCHAIN",
      liveApprovedParticipantCount: 5, pdfReportStatus: "pendiente_cierre_ventas", pdfReport: null,
      wallets: [], draw: null, attemptHistory: [], winner: null,
    });
  });

  it("incluye el reporte oficial del PDF cuando ya está disponible", async () => {
    const deps = makeDeps();
    deps.getOrGenerateReport.execute.mockResolvedValue({
      status: "disponible",
      report: {
        id: "report-1", eventId: "event-1", pdfPath: "/uploads/events/event-1/audit-reports/x.pdf",
        pdfSha256: "a".repeat(64), participantCount: 3, generatedAt: new Date("2026-11-01T00:00:00.000Z"),
      },
    });
    const useCase = new GetEventAuditDataUseCase(deps.publicAuditDataRepository, deps.drawAttemptHistoryRepository, deps.getOrGenerateReport as unknown as GetOrGenerateEventAuditReportUseCase);

    const result = await useCase.execute("event-1");

    expect(result.pdfReportStatus).toBe("disponible");
    expect(result.pdfReport).toEqual({
      pdfUrl: "/uploads/events/event-1/audit-reports/x.pdf", pdfSha256: "a".repeat(64),
      generatedAt: "2026-11-01T00:00:00.000Z", participantCount: 3,
    });
  });

  it("incluye ganador y entrega de premio cuando existen, con formulaDescription fija y blockNumber como string", async () => {
    const deps = makeDeps();
    deps.publicAuditDataRepository.findDrawResult.mockResolvedValue({
      method: "BLOCKCHAIN", status: "COMPLETADO", winningNumber: "07", blockNumber: "123456", blockHash: "0xabc",
      sha256Hash: "deadbeef", lotteryName: null, officialUrl: null, screenshotUrl: null,
    });
    deps.publicAuditDataRepository.findWinner.mockResolvedValue({
      eventDrawWinnerId: "winner-1", publicName: "Ana Pérez", numbers: [7], quantity: 1,
    });
    deps.publicAuditDataRepository.findPrizeDelivery.mockResolvedValue({
      destinationWallet: "0x1111111111111111111111111111111111111111", deliveryTxHash: "0xdeliveryhash",
      deliveredAt: new Date("2026-08-01T12:00:00.000Z"),
    });
    const useCase = new GetEventAuditDataUseCase(deps.publicAuditDataRepository, deps.drawAttemptHistoryRepository, deps.getOrGenerateReport as unknown as GetOrGenerateEventAuditReportUseCase);

    const result = await useCase.execute("event-1");

    expect(result.draw).toEqual(expect.objectContaining({
      method: "BLOCKCHAIN", winningNumber: "07", blockNumber: "123456",
      formulaDescription: "sha256(blockHash + eventId) mod 10^digitCount",
    }));
    expect(deps.publicAuditDataRepository.findPrizeDelivery).toHaveBeenCalledWith("winner-1");
    expect(result.winner).toEqual({
      publicName: "Ana Pérez", numbers: [7], quantity: 1,
      prizeDelivery: { destinationWallet: "0x1111111111111111111111111111111111111111", deliveryTxHash: "0xdeliveryhash", deliveredAt: "2026-08-01T12:00:00.000Z" },
    });
    // Nunca se expone contacto del ganador.
    expect(JSON.stringify(result.winner)).not.toContain("whatsapp");
  });
});
