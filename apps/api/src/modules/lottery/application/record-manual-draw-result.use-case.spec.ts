import { ConflictException, NotFoundException, BadRequestException } from "@nestjs/common";
import { EventDrawRepository } from "../domain/event-draw.repository";
import { EventRepository } from "../../campaigns/domain/event.repository";
import { FinalizeEventDrawUseCase } from "./finalize-event-draw.use-case";
import { RecordManualDrawResultUseCase } from "./record-manual-draw-result.use-case";

const baseEvent = {
  id: "event-1", campaignId: "campaign-1", name: "x", prizeDescription: "x",
  eventDate: new Date(Date.now() - 60_000), selectionMethod: "LOTTERY" as const, digitCount: 2,
  maxBuyersPerNumber: 3, numberPrice: 1, salesCutoffMinutes: 120, receivingWalletAddress: null,
  lotteryName: null, status: "ACTIVA" as const, createdAt: new Date(), updatedAt: new Date(),
};

function makeEventRepository(overrides: Partial<jest.Mocked<EventRepository>> = {}): jest.Mocked<EventRepository> {
  return {
    create: jest.fn(), findById: jest.fn().mockResolvedValue(baseEvent), listByCampaign: jest.fn(),
    update: jest.fn(), updateReceivingWalletAddress: jest.fn(), findDueForBlockchainDraw: jest.fn(),
    delete: jest.fn(), ...overrides,
  };
}

function makeEventDrawRepository(overrides: Partial<jest.Mocked<EventDrawRepository>> = {}): jest.Mocked<EventDrawRepository> {
  return {
    claimAttempt: jest.fn(), findByEventId: jest.fn().mockResolvedValue(null),
    rescheduleWithoutProgress: jest.fn(), recordFailedAttempt: jest.fn(), completeDraw: jest.fn(),
    ensureExistsForManualEntry: jest.fn(), ...overrides,
  };
}

describe("RecordManualDrawResultUseCase", () => {
  it("rechaza con ConflictException si el evento no usa selectionMethod LOTTERY", async () => {
    const eventRepository = makeEventRepository({ findById: jest.fn().mockResolvedValue({ ...baseEvent, selectionMethod: "BLOCKCHAIN" }) });
    const eventDrawRepository = makeEventDrawRepository();
    const finalizeEventDraw = { execute: jest.fn() } as unknown as FinalizeEventDrawUseCase;
    const useCase = new RecordManualDrawResultUseCase(eventRepository, eventDrawRepository, finalizeEventDraw);

    await expect(useCase.execute({
      campaignId: "campaign-1", eventId: "event-1", winningNumber: "07", lotteryName: "Lotería Nacional", officialUrl: "https://loterianacional.example/resultados", screenshotUrl: null,
      actorUserId: "admin-1", ip: null, userAgent: null,
    })).rejects.toThrow(ConflictException);
  });

  it("lanza NotFoundException si el evento pertenece a otra campaña", async () => {
    const eventRepository = makeEventRepository({ findById: jest.fn().mockResolvedValue({ ...baseEvent, campaignId: "otra" }) });
    const eventDrawRepository = makeEventDrawRepository();
    const finalizeEventDraw = { execute: jest.fn() } as unknown as FinalizeEventDrawUseCase;
    const useCase = new RecordManualDrawResultUseCase(eventRepository, eventDrawRepository, finalizeEventDraw);

    await expect(useCase.execute({
      campaignId: "campaign-1", eventId: "event-1", winningNumber: "07", lotteryName: "Lotería Nacional", officialUrl: "https://loterianacional.example/resultados", screenshotUrl: null,
      actorUserId: "admin-1", ip: null, userAgent: null,
    })).rejects.toThrow(NotFoundException);
  });

  it("rechaza con ConflictException si el evento no está ACTIVA", async () => {
    const eventRepository = makeEventRepository({ findById: jest.fn().mockResolvedValue({ ...baseEvent, status: "BORRADOR" }) });
    const eventDrawRepository = makeEventDrawRepository();
    const finalizeEventDraw = { execute: jest.fn() } as unknown as FinalizeEventDrawUseCase;
    const useCase = new RecordManualDrawResultUseCase(eventRepository, eventDrawRepository, finalizeEventDraw);

    await expect(useCase.execute({
      campaignId: "campaign-1", eventId: "event-1", winningNumber: "07", lotteryName: "Lotería Nacional", officialUrl: "https://loterianacional.example/resultados", screenshotUrl: null,
      actorUserId: "admin-1", ip: null, userAgent: null,
    })).rejects.toThrow(ConflictException);
  });

  it("rechaza con ConflictException si aún no llega eventDate", async () => {
    const eventRepository = makeEventRepository({ findById: jest.fn().mockResolvedValue({ ...baseEvent, eventDate: new Date(Date.now() + 60 * 60_000) }) });
    const eventDrawRepository = makeEventDrawRepository();
    const finalizeEventDraw = { execute: jest.fn() } as unknown as FinalizeEventDrawUseCase;
    const useCase = new RecordManualDrawResultUseCase(eventRepository, eventDrawRepository, finalizeEventDraw);

    await expect(useCase.execute({
      campaignId: "campaign-1", eventId: "event-1", winningNumber: "07", lotteryName: "Lotería Nacional", officialUrl: "https://loterianacional.example/resultados", screenshotUrl: null,
      actorUserId: "admin-1", ip: null, userAgent: null,
    })).rejects.toThrow(ConflictException);
  });

  it("rechaza con BadRequestException si winningNumber no tiene exactamente digitCount dígitos", async () => {
    const eventRepository = makeEventRepository(); // digitCount: 2
    const eventDrawRepository = makeEventDrawRepository();
    const finalizeEventDraw = { execute: jest.fn() } as unknown as FinalizeEventDrawUseCase;
    const useCase = new RecordManualDrawResultUseCase(eventRepository, eventDrawRepository, finalizeEventDraw);

    await expect(useCase.execute({
      campaignId: "campaign-1", eventId: "event-1", winningNumber: "7", lotteryName: "Lotería Nacional", officialUrl: "https://loterianacional.example/resultados", screenshotUrl: null,
      actorUserId: "admin-1", ip: null, userAgent: null,
    })).rejects.toThrow(BadRequestException);
  });

  it("rechaza con ConflictException si el sorteo ya está COMPLETADO — inmutable", async () => {
    const eventRepository = makeEventRepository();
    const eventDrawRepository = makeEventDrawRepository({
      findByEventId: jest.fn().mockResolvedValue({ status: "COMPLETADO" }),
    });
    const finalizeEventDraw = { execute: jest.fn() } as unknown as FinalizeEventDrawUseCase;
    const useCase = new RecordManualDrawResultUseCase(eventRepository, eventDrawRepository, finalizeEventDraw);

    await expect(useCase.execute({
      campaignId: "campaign-1", eventId: "event-1", winningNumber: "07", lotteryName: "Lotería Nacional", officialUrl: "https://loterianacional.example/resultados", screenshotUrl: null,
      actorUserId: "admin-1", ip: null, userAgent: null,
    })).rejects.toThrow(ConflictException);
    expect(finalizeEventDraw.execute).not.toHaveBeenCalled();
  });

  it("éxito: asegura la fila, y llama a FinalizeEventDrawUseCase con method LOTTERY y la evidencia estructurada", async () => {
    const eventRepository = makeEventRepository();
    const eventDrawRepository = makeEventDrawRepository();
    const finalizeEventDraw = { execute: jest.fn().mockResolvedValue({ winnersCount: 1 }) } as unknown as FinalizeEventDrawUseCase;
    const useCase = new RecordManualDrawResultUseCase(eventRepository, eventDrawRepository, finalizeEventDraw);

    const result = await useCase.execute({
      campaignId: "campaign-1", eventId: "event-1", winningNumber: "07",
      lotteryName: "Lotería Nacional", officialUrl: "https://loterianacional.example/resultados", screenshotUrl: null,
      actorUserId: "admin-1", ip: "127.0.0.1", userAgent: "test",
    });

    expect(result).toEqual({ winnersCount: 1 });
    expect(eventDrawRepository.ensureExistsForManualEntry).toHaveBeenCalledWith("event-1");
    expect(finalizeEventDraw.execute).toHaveBeenCalledWith(expect.objectContaining({
      eventId: "event-1", winningNumber: "07", method: "LOTTERY",
      lotteryName: "Lotería Nacional", officialUrl: "https://loterianacional.example/resultados", screenshotUrl: null,
      eventDeclaredLotteryName: null, enteredByUserId: "admin-1",
      actorUserId: "admin-1", ip: "127.0.0.1", userAgent: "test",
    }));
  });

  it("cuando lotteryName difiere del declarado en Event, pasa eventDeclaredLotteryName y lo deja auditable (no bloquea)", async () => {
    const eventRepository = makeEventRepository({ findById: jest.fn().mockResolvedValue({ ...baseEvent, lotteryName: "Lotería Nacional" }) });
    const eventDrawRepository = makeEventDrawRepository();
    const finalizeEventDraw = { execute: jest.fn().mockResolvedValue({ winnersCount: 0 }) } as unknown as FinalizeEventDrawUseCase;
    const useCase = new RecordManualDrawResultUseCase(eventRepository, eventDrawRepository, finalizeEventDraw);

    await useCase.execute({
      campaignId: "campaign-1", eventId: "event-1", winningNumber: "07",
      lotteryName: "Lotería Nacional (corregido)", officialUrl: "https://x.example/r", screenshotUrl: null,
      actorUserId: "admin-1", ip: null, userAgent: null,
    });

    expect(finalizeEventDraw.execute).toHaveBeenCalledWith(expect.objectContaining({
      lotteryName: "Lotería Nacional (corregido)", eventDeclaredLotteryName: "Lotería Nacional",
    }));
  });
});
