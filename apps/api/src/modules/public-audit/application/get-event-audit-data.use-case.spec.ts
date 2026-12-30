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
    findPrizeDelivery: jest.fn(), findFreeze: jest.fn().mockResolvedValue(null),
    listReceivingWallets: jest.fn().mockResolvedValue([]),
    listPostponements: jest.fn().mockResolvedValue([]),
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
      drawRuleVersion: 1, timeline: null, freeze: null, recalculationSteps: null,
      wallets: [], postponements: [], draw: null, attemptHistory: [], winner: null,
    });
  });

  it("publica los aplazamientos del sorteo con fecha anterior, nueva y motivo", async () => {
    const deps = makeDeps();
    deps.publicAuditDataRepository.listPostponements.mockResolvedValue([
      { previousDate: new Date("2026-12-01T20:00:00Z"), newDate: new Date("2026-12-08T20:00:00Z"), reason: "No se vendieron todos los números", createdAt: new Date("2026-11-30T10:00:00Z") },
    ]);
    const useCase = new GetEventAuditDataUseCase(deps.publicAuditDataRepository, deps.drawAttemptHistoryRepository, deps.getOrGenerateReport as unknown as GetOrGenerateEventAuditReportUseCase);
    const result = await useCase.execute("event-1");
    expect(result.postponements).toEqual([
      { previousDate: "2026-12-01T20:00:00.000Z", newDate: "2026-12-08T20:00:00.000Z", reason: "No se vendieron todos los números", postponedAt: "2026-11-30T10:00:00.000Z" },
    ]);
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
      winnerIndex: null, soldNumbersCount: null, blockTimestamp: null, blockFinalized: null, crossChecked: null,
    });
    deps.publicAuditDataRepository.findWinner.mockResolvedValue({
      eventDrawWinnerId: "winner-1", publicName: "Ana Pérez", numbers: [7], quantity: 1,
    });
    deps.publicAuditDataRepository.findPrizeDelivery.mockResolvedValue({
      destinationWallet: "0x1111111111111111111111111111111111111111", deliveryTxHash: "0xdeliveryhash",
      deliveredAt: new Date("2026-08-01T12:00:00.000Z"),
      verifiedOnChain: true, verifiedBlockNumber: "900", verifiedAmount: "100",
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
      prizeDelivery: { destinationWallet: "0x1111111111111111111111111111111111111111", deliveryTxHash: "0xdeliveryhash", deliveredAt: "2026-08-01T12:00:00.000Z", verifiedOnChain: true, verifiedBlockNumber: "900", verifiedAmount: "100" },
    });
    // Nunca se expone contacto del ganador.
    expect(JSON.stringify(result.winner)).not.toContain("whatsapp");
  });

  it("evento con regla A+B: expone línea de tiempo, congelamiento, evidencia del bloque y pasos para recalcular", async () => {
    const deps = makeDeps();
    deps.publicAuditDataRepository.findEventForAudit.mockResolvedValue({ ...baseEventForAudit, drawRuleVersion: 2 });
    deps.publicAuditDataRepository.findFreeze.mockResolvedValue({
      frozenAt: new Date("2026-12-01T19:50:01.000Z"), freezeAt: new Date("2026-12-01T19:50:00.000Z"), closeAt: new Date("2026-12-01T18:00:00.000Z"),
      numbers: [3, 9, 41], numbersSha256: "ab".repeat(32), approvedOrdersCount: 3, excludedOrdersCount: 1, lateFreeze: false,
    });
    deps.publicAuditDataRepository.findDrawResult.mockResolvedValue({
      method: "BLOCKCHAIN", status: "COMPLETADO", winningNumber: "09", blockNumber: "99", blockHash: "0xabc", sha256Hash: "dead",
      lotteryName: null, officialUrl: null, screenshotUrl: null, winnerIndex: 1, soldNumbersCount: 3,
      blockTimestamp: new Date("2026-12-01T20:00:02.000Z"), blockFinalized: true, crossChecked: true,
    });
    const useCase = new GetEventAuditDataUseCase(deps.publicAuditDataRepository, deps.drawAttemptHistoryRepository, deps.getOrGenerateReport as unknown as GetOrGenerateEventAuditReportUseCase);

    const result = await useCase.execute("event-1");

    expect(result.drawRuleVersion).toBe(2);
    expect(result.timeline).toEqual({ closeAt: "2026-12-01T18:00:00.000Z", freezeAt: "2026-12-01T19:50:00.000Z", drawAt: "2026-12-01T20:00:00.000Z" });
    expect(result.freeze).toEqual(expect.objectContaining({ numbersCount: 3, numbers: [3, 9, 41], excludedOrdersCount: 1, lateFreeze: false }));
    expect(result.draw).toEqual(expect.objectContaining({
      winnerIndex: 1, soldNumbersCount: 3, blockFinalized: true, crossChecked: true, blockTimestamp: "2026-12-01T20:00:02.000Z",
      formulaDescription: expect.stringContaining("mod N"),
    }));
    expect(result.recalculationSteps).toHaveLength(4);
  });

  it("evento con regla original: sin línea de tiempo ni congelamiento", async () => {
    const deps = makeDeps();
    const useCase = new GetEventAuditDataUseCase(deps.publicAuditDataRepository, deps.drawAttemptHistoryRepository, deps.getOrGenerateReport as unknown as GetOrGenerateEventAuditReportUseCase);
    const result = await useCase.execute("event-1");
    expect(result.drawRuleVersion).toBe(1);
    expect(result.timeline).toBeNull();
    expect(result.freeze).toBeNull();
  });

  it("avisa claramente cuando el sorteo A+B salió sin verificación cruzada", async () => {
    const deps = makeDeps();
    deps.publicAuditDataRepository.findEventForAudit.mockResolvedValue({ ...baseEventForAudit, drawRuleVersion: 2 });
    deps.publicAuditDataRepository.findDrawResult.mockResolvedValue({
      method: "BLOCKCHAIN", status: "COMPLETADO", winningNumber: "09", blockNumber: "99", blockHash: "0xabc", sha256Hash: "dead",
      lotteryName: null, officialUrl: null, screenshotUrl: null, winnerIndex: 1, soldNumbersCount: 3,
      blockTimestamp: new Date(), blockFinalized: true, crossChecked: false,
    });
    const useCase = new GetEventAuditDataUseCase(deps.publicAuditDataRepository, deps.drawAttemptHistoryRepository, deps.getOrGenerateReport as unknown as GetOrGenerateEventAuditReportUseCase);
    const result = await useCase.execute("event-1");
    expect(result.draw?.crossChecked).toBe(false);
    expect(result.draw?.crossCheckWarning).toContain("no hubo verificación cruzada");
  });
});
