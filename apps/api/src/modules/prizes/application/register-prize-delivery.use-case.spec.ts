import { BadRequestException, ConflictException, NotFoundException } from "@nestjs/common";
import { EventRepository } from "../../campaigns/domain/event.repository";
import { EventDrawWinnerListRepository } from "../domain/event-draw-winner-list.repository";
import { PrizeDeliveryRepository } from "../domain/prize-delivery.repository";
import { RecordAuditEventUseCase } from "../../audit/application/record-audit-event.use-case";
import { RegisterPrizeDeliveryUseCase } from "./register-prize-delivery.use-case";

const baseEvent = {
  id: "event-1", campaignId: "campaign-1", name: "x", prizeDescription: "x", eventDate: new Date(),
  selectionMethod: "LOTTERY" as const, digitCount: 2, maxBuyersPerNumber: 1, numberPrice: 1,
  salesCutoffMinutes: 120, receivingWalletAddress: null, lotteryName: null, prizeAmount: "100", prizeCurrency: "USDT_BEP20" as const, drawRuleVersion: 2, status: "FINALIZADA" as const,
  createdAt: new Date(), updatedAt: new Date(),
};
const baseWinnerRef = { id: "winner-1", eventId: "event-1", orderId: "order-1" };
const baseDelivery = {
  id: "delivery-1", eventDrawWinnerId: "winner-1", destinationWallet: "0x1111111111111111111111111111111111111111",
  deliveryTxHash: "0xabc", deliveredAt: new Date("2026-08-01T12:00:00.000Z"), registeredByUserId: "admin-1", createdAt: new Date(),
};

function makeDeps() {
  const eventRepository = { findById: jest.fn().mockResolvedValue(baseEvent) } as unknown as jest.Mocked<EventRepository>;
  const winnerListRepository = { findById: jest.fn().mockResolvedValue(baseWinnerRef), listByEvent: jest.fn() } as unknown as jest.Mocked<EventDrawWinnerListRepository>;
  const prizeDeliveryRepository = {
    findByEventDrawWinnerId: jest.fn().mockResolvedValue(null),
    create: jest.fn().mockResolvedValue(baseDelivery),
  } as unknown as jest.Mocked<PrizeDeliveryRepository>;
  const recordAuditEvent = { execute: jest.fn() } as unknown as RecordAuditEventUseCase;
  return { eventRepository, winnerListRepository, prizeDeliveryRepository, recordAuditEvent };
}

const baseInput = {
  campaignId: "campaign-1", eventId: "event-1", eventDrawWinnerId: "winner-1",
  destinationWallet: "0x1111111111111111111111111111111111111111", deliveryTxHash: "0xabc",
  deliveredAt: new Date("2026-08-01T12:00:00.000Z"), actorUserId: "admin-1", ip: null, userAgent: null,
};

describe("RegisterPrizeDeliveryUseCase", () => {
  it("lanza NotFoundException si el evento no pertenece a la campaña", async () => {
    const deps = makeDeps();
    deps.eventRepository.findById.mockResolvedValue({ ...baseEvent, campaignId: "otra" });
    const useCase = new RegisterPrizeDeliveryUseCase(deps.eventRepository, deps.winnerListRepository, deps.prizeDeliveryRepository, deps.recordAuditEvent);

    await expect(useCase.execute(baseInput)).rejects.toThrow(NotFoundException);
  });

  it("lanza NotFoundException si el ganador no pertenece al evento", async () => {
    const deps = makeDeps();
    deps.winnerListRepository.findById.mockResolvedValue({ ...baseWinnerRef, eventId: "otro-evento" });
    const useCase = new RegisterPrizeDeliveryUseCase(deps.eventRepository, deps.winnerListRepository, deps.prizeDeliveryRepository, deps.recordAuditEvent);

    await expect(useCase.execute(baseInput)).rejects.toThrow(NotFoundException);
  });

  it("lanza BadRequestException si destinationWallet no es una dirección válida", async () => {
    const deps = makeDeps();
    const useCase = new RegisterPrizeDeliveryUseCase(deps.eventRepository, deps.winnerListRepository, deps.prizeDeliveryRepository, deps.recordAuditEvent);

    await expect(useCase.execute({ ...baseInput, destinationWallet: "no-es-una-wallet" })).rejects.toThrow(BadRequestException);
    expect(deps.prizeDeliveryRepository.create).not.toHaveBeenCalled();
  });

  it("lanza ConflictException si el ganador ya tiene una entrega registrada — inmutable", async () => {
    const deps = makeDeps();
    deps.prizeDeliveryRepository.findByEventDrawWinnerId.mockResolvedValue(baseDelivery);
    const useCase = new RegisterPrizeDeliveryUseCase(deps.eventRepository, deps.winnerListRepository, deps.prizeDeliveryRepository, deps.recordAuditEvent);

    await expect(useCase.execute(baseInput)).rejects.toThrow(ConflictException);
    expect(deps.prizeDeliveryRepository.create).not.toHaveBeenCalled();
  });

  it("éxito: registra la entrega y audita PRIZE_DELIVERY_REGISTERED con metadata completa", async () => {
    const deps = makeDeps();
    const useCase = new RegisterPrizeDeliveryUseCase(deps.eventRepository, deps.winnerListRepository, deps.prizeDeliveryRepository, deps.recordAuditEvent);

    const result = await useCase.execute({ ...baseInput, actorUserId: "admin-1", ip: "127.0.0.1", userAgent: "test" });

    expect(result).toEqual(baseDelivery);
    expect(deps.prizeDeliveryRepository.create).toHaveBeenCalledWith({
      eventDrawWinnerId: "winner-1", destinationWallet: "0x1111111111111111111111111111111111111111",
      deliveryTxHash: "0xabc", deliveredAt: baseInput.deliveredAt, registeredByUserId: "admin-1",
    });
    expect(deps.recordAuditEvent.execute).toHaveBeenCalledWith(expect.objectContaining({
      actorUserId: "admin-1", action: "PRIZE_DELIVERY_REGISTERED", entityType: "Event", entityId: "event-1",
      ip: "127.0.0.1", userAgent: "test",
      metadata: expect.objectContaining({
        eventDrawWinnerId: "winner-1", orderId: "order-1",
        destinationWallet: "0x1111111111111111111111111111111111111111", deliveryTxHash: "0xabc",
      }),
    }));
  });
});
