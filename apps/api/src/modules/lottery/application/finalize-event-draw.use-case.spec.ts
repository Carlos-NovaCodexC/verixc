import { EventDrawRepository } from "../domain/event-draw.repository";
import { EventRepository } from "../../campaigns/domain/event.repository";
import { OrderRepository } from "../../orders/domain/order.repository";
import { RecordAuditEventUseCase } from "../../audit/application/record-audit-event.use-case";
import { FinalizeEventDrawUseCase } from "./finalize-event-draw.use-case";

function makeEventDrawRepository(overrides: Partial<jest.Mocked<EventDrawRepository>> = {}): jest.Mocked<EventDrawRepository> {
  return {
    claimAttempt: jest.fn(), findByEventId: jest.fn(), rescheduleWithoutProgress: jest.fn(),
    recordFailedAttempt: jest.fn(), completeDraw: jest.fn(), ensureExistsForManualEntry: jest.fn(), deleteIfNotCompleted: jest.fn(), ...overrides,
  };
}

function makeOrderRepository(overrides: Partial<jest.Mocked<OrderRepository>> = {}): jest.Mocked<OrderRepository> {
  return {
    reserveOrder: jest.fn(), findById: jest.fn(), findByAccessToken: jest.fn(), listByEvent: jest.fn(),
    existsByEvent: jest.fn(), existsApprovedByEvent: jest.fn(),
    findApprovedByEventAndNumber: jest.fn().mockResolvedValue([]),
    updateStatus: jest.fn(), listNumbersByEvent: jest.fn(), findExpiredReserved: jest.fn(), findByContactAndHashTail: jest.fn(), listForExport: jest.fn(), ...overrides,
  };
}

function makeEventRepository(overrides: Partial<jest.Mocked<EventRepository>> = {}): jest.Mocked<EventRepository> {
  return {
    create: jest.fn(), findById: jest.fn(), listByCampaign: jest.fn(), update: jest.fn(), findDueForBlockchainDraw: jest.fn(), delete: jest.fn(), ...overrides,
  };
}

describe("FinalizeEventDrawUseCase", () => {
  it("con un ganador: crea el registro, marca FINALIZADA, y audita DRAW_COMPLETED con winnersCount=1", async () => {
    const eventDrawRepository = makeEventDrawRepository();
    const orderRepository = makeOrderRepository({
      findApprovedByEventAndNumber: jest.fn().mockResolvedValue([{ id: "order-1" }]),
    });
    const eventRepository = makeEventRepository();
    const recordAuditEvent = { execute: jest.fn() } as unknown as RecordAuditEventUseCase;
    const useCase = new FinalizeEventDrawUseCase(eventDrawRepository, orderRepository, eventRepository, recordAuditEvent);

    const result = await useCase.execute({
      eventId: "event-1", winningNumber: "07", method: "BLOCKCHAIN",
      blockNumber: 123n, blockHash: "0xabc", sha256Hash: "0xdigest",
      actorUserId: null, ip: null, userAgent: null,
    });

    expect(result).toEqual({ winnersCount: 1 });
    expect(orderRepository.findApprovedByEventAndNumber).toHaveBeenCalledWith("event-1", 7);
    expect(eventDrawRepository.completeDraw).toHaveBeenCalledWith("event-1", expect.objectContaining({
      winningNumber: "07", blockNumber: 123n, blockHash: "0xabc", sha256Hash: "0xdigest",
      winnerOrderIds: ["order-1"],
    }));
    expect(eventRepository.update).toHaveBeenCalledWith("event-1", { status: "FINALIZADA" });
    expect(recordAuditEvent.execute).toHaveBeenCalledWith(expect.objectContaining({
      action: "DRAW_COMPLETED",
      entityType: "Event",
      entityId: "event-1",
      metadata: expect.objectContaining({ winnerOrderIds: ["order-1"], winnersCount: 1 }),
    }));
  });

  it("con múltiples ganadores (maxBuyersPerNumber): incluye todos los orderId", async () => {
    const eventDrawRepository = makeEventDrawRepository();
    const orderRepository = makeOrderRepository({
      findApprovedByEventAndNumber: jest.fn().mockResolvedValue([{ id: "order-1" }, { id: "order-2" }]),
    });
    const eventRepository = makeEventRepository();
    const recordAuditEvent = { execute: jest.fn() } as unknown as RecordAuditEventUseCase;
    const useCase = new FinalizeEventDrawUseCase(eventDrawRepository, orderRepository, eventRepository, recordAuditEvent);

    const result = await useCase.execute({
      eventId: "event-1", winningNumber: "07", method: "BLOCKCHAIN",
      blockNumber: 123n, blockHash: "0xabc", sha256Hash: "0xdigest",
      actorUserId: null, ip: null, userAgent: null,
    });

    expect(result).toEqual({ winnersCount: 2 });
    expect(eventDrawRepository.completeDraw).toHaveBeenCalledWith("event-1", expect.objectContaining({
      winnerOrderIds: ["order-1", "order-2"],
    }));
  });

  it("LOTTERY con cero ganadores: igual queda FINALIZADA, y AuditLog.metadata.winnersCount es 0 explícito, no inferido de winnerOrderIds.length", async () => {
    const eventDrawRepository = makeEventDrawRepository();
    const orderRepository = makeOrderRepository({ findApprovedByEventAndNumber: jest.fn().mockResolvedValue([]) });
    const eventRepository = makeEventRepository();
    const recordAuditEvent = { execute: jest.fn() } as unknown as RecordAuditEventUseCase;
    const useCase = new FinalizeEventDrawUseCase(eventDrawRepository, orderRepository, eventRepository, recordAuditEvent);

    const result = await useCase.execute({
      eventId: "event-1", winningNumber: "99", method: "LOTTERY",
      lotteryName: "Lotería Nacional", officialUrl: "https://x.example/r", screenshotUrl: null,
      eventDeclaredLotteryName: "Lotería Nacional", enteredByUserId: "admin-1",
      actorUserId: "admin-1", ip: "127.0.0.1", userAgent: "test",
    });

    expect(result).toEqual({ winnersCount: 0 });
    expect(eventRepository.update).toHaveBeenCalledWith("event-1", { status: "FINALIZADA" });
    expect(recordAuditEvent.execute).toHaveBeenCalledWith(expect.objectContaining({
      action: "MANUAL_DRAW_RECORDED",
      metadata: expect.objectContaining({
        winnerOrderIds: [], winnersCount: 0,
        lotteryName: "Lotería Nacional", officialUrl: "https://x.example/r", screenshotUrl: null,
        eventDeclaredLotteryName: "Lotería Nacional", lotteryNameMismatch: false,
      }),
    }));
  });

  it("LOTTERY con lotteryName distinto del declarado en Event: audita lotteryNameMismatch=true", async () => {
    const eventDrawRepository = makeEventDrawRepository();
    const orderRepository = makeOrderRepository({ findApprovedByEventAndNumber: jest.fn().mockResolvedValue([]) });
    const eventRepository = makeEventRepository();
    const recordAuditEvent = { execute: jest.fn() } as unknown as RecordAuditEventUseCase;
    const useCase = new FinalizeEventDrawUseCase(eventDrawRepository, orderRepository, eventRepository, recordAuditEvent);

    await useCase.execute({
      eventId: "event-1", winningNumber: "99", method: "LOTTERY",
      lotteryName: "Lotería Nacional (corregido)", officialUrl: "https://x.example/r", screenshotUrl: null,
      eventDeclaredLotteryName: "Lotería Nacional", enteredByUserId: "admin-1",
      actorUserId: "admin-1", ip: null, userAgent: null,
    });

    expect(recordAuditEvent.execute).toHaveBeenCalledWith(expect.objectContaining({
      metadata: expect.objectContaining({ lotteryNameMismatch: true }),
    }));
  });

  it("el metadata de auditoría nunca contiene un BigInt crudo (blockNumber se convierte a string)", async () => {
    const eventDrawRepository = makeEventDrawRepository();
    const orderRepository = makeOrderRepository({ findApprovedByEventAndNumber: jest.fn().mockResolvedValue([{ id: "order-1" }]) });
    const eventRepository = makeEventRepository();
    const recordAuditEvent = { execute: jest.fn() } as unknown as RecordAuditEventUseCase;
    const useCase = new FinalizeEventDrawUseCase(eventDrawRepository, orderRepository, eventRepository, recordAuditEvent);

    await useCase.execute({
      eventId: "event-1", winningNumber: "07", method: "BLOCKCHAIN",
      blockNumber: 123n, blockHash: "0xabc", sha256Hash: "0xdigest",
      actorUserId: null, ip: null, userAgent: null,
    });

    const call = (recordAuditEvent.execute as jest.Mock).mock.calls[0][0];
    expect(() => JSON.stringify(call.metadata)).not.toThrow();
    expect(typeof call.metadata.blockNumber).toBe("string");
  });
});
