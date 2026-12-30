import { ConflictException, NotFoundException } from "@nestjs/common";
import { OrderRepository } from "../../orders/domain/order.repository";
import { EventRepository } from "../domain/event.repository";
import { RecordAuditEventUseCase } from "../../audit/application/record-audit-event.use-case";
import { UpdateEventUseCase } from "./update-event.use-case";

const baseEvent = {
  id: "event-1", campaignId: "campaign-1", name: "old", prizeDescription: "old",
  eventDate: new Date("2026-01-01"), selectionMethod: "BLOCKCHAIN" as const, digitCount: 3,
  maxBuyersPerNumber: 5, numberPrice: 2, salesCutoffMinutes: 120, receivingWalletAddress: null,
  lotteryName: null, prizeAmount: "100", prizeCurrency: "USDT_BEP20" as const, drawRuleVersion: 2, status: "BORRADOR" as const, createdAt: new Date(), updatedAt: new Date(),
};

const updateInput = {
  name: "nuevo", prizeDescription: "old", eventDate: new Date("2026-01-01"),
  selectionMethod: "BLOCKCHAIN" as const, digitCount: 3, maxBuyersPerNumber: 5, numberPrice: 2,
  salesCutoffMinutes: 120, lotteryName: null, prizeAmount: "100", prizeCurrency: "USDT_BEP20" as const,
};

function makeRepository(overrides: Partial<jest.Mocked<EventRepository>> = {}): jest.Mocked<EventRepository> {
  return {
    create: jest.fn(), findById: jest.fn().mockResolvedValue(baseEvent),
    listByCampaign: jest.fn(), update: jest.fn().mockResolvedValue({ ...baseEvent, name: "nuevo" }), findDueForBlockchainDraw: jest.fn(), delete: jest.fn(), ...overrides,
  };
}

function orderRepository(hasApproved: boolean): OrderRepository {
  return { existsApprovedByEvent: jest.fn().mockResolvedValue(hasApproved) } as unknown as OrderRepository;
}

describe("UpdateEventUseCase", () => {
  it("rechaza (409) cambiar campos críticos desde la primera orden aprobada, sin guardar nada, y lo audita", async () => {
    const eventRepository = makeRepository();
    const recordAuditEvent = { execute: jest.fn() } as unknown as RecordAuditEventUseCase;
    const useCase = new UpdateEventUseCase(eventRepository, orderRepository(true), recordAuditEvent);

    await expect(
      useCase.execute("campaign-1", "event-1", { ...updateInput, numberPrice: 99, eventDate: new Date("2030-01-01") }, "actor-1"),
    ).rejects.toThrow(ConflictException);
    expect(eventRepository.update).not.toHaveBeenCalled();
    expect(recordAuditEvent.execute).toHaveBeenCalledWith(
      expect.objectContaining({ action: "EVENT_UPDATE_BLOCKED", entityId: "event-1", metadata: { fields: ["eventDate", "numberPrice"] } }),
    );
  });

  it("con órdenes aprobadas sí permite cambiar campos no críticos (nombre)", async () => {
    const eventRepository = makeRepository();
    const recordAuditEvent = { execute: jest.fn() } as unknown as RecordAuditEventUseCase;
    const useCase = new UpdateEventUseCase(eventRepository, orderRepository(true), recordAuditEvent);

    await useCase.execute("campaign-1", "event-1", updateInput, "actor-1");
    expect(eventRepository.update).toHaveBeenCalled();
  });

  it("actualiza el evento y registra auditoría", async () => {
    const eventRepository = makeRepository();
    const recordAuditEvent = { execute: jest.fn() } as unknown as RecordAuditEventUseCase;
    const useCase = new UpdateEventUseCase(eventRepository, orderRepository(false), recordAuditEvent);

    const result = await useCase.execute("campaign-1", "event-1", updateInput, "super-admin-1");

    expect(result.name).toBe("nuevo");
    expect(recordAuditEvent.execute).toHaveBeenCalledWith(
      expect.objectContaining({ action: "EVENT_UPDATED", entityId: "event-1" }),
    );
  });

  it("rechaza un cierre de ventas menor a 60 min en eventos con la regla A+B, sin guardar", async () => {
    const eventRepository = makeRepository();
    const useCase = new UpdateEventUseCase(eventRepository, orderRepository(false), { execute: jest.fn() } as unknown as RecordAuditEventUseCase);
    await expect(useCase.execute("campaign-1", "event-1", { ...updateInput, salesCutoffMinutes: 30 }, "a")).rejects.toThrow("al menos 60");
    expect(eventRepository.update).not.toHaveBeenCalled();
  });

  it("lanza NotFoundException si el evento no existe", async () => {
    const eventRepository = makeRepository({ findById: jest.fn().mockResolvedValue(null) });
    const recordAuditEvent = { execute: jest.fn() } as unknown as RecordAuditEventUseCase;
    const useCase = new UpdateEventUseCase(eventRepository, orderRepository(false), recordAuditEvent);

    await expect(useCase.execute("campaign-1", "no-existe", updateInput, "actor-1")).rejects.toThrow(NotFoundException);
  });

  it("lanza NotFoundException si el evento pertenece a otra campaña", async () => {
    const eventRepository = makeRepository({ findById: jest.fn().mockResolvedValue({ ...baseEvent, campaignId: "otra-campaña" }) });
    const recordAuditEvent = { execute: jest.fn() } as unknown as RecordAuditEventUseCase;
    const useCase = new UpdateEventUseCase(eventRepository, orderRepository(false), recordAuditEvent);

    await expect(useCase.execute("campaign-1", "event-1", updateInput, "actor-1")).rejects.toThrow(NotFoundException);
  });

  it("persiste lotteryName cuando se provee", async () => {
    const eventRepository = makeRepository();
    const recordAuditEvent = { execute: jest.fn() } as unknown as RecordAuditEventUseCase;
    const useCase = new UpdateEventUseCase(eventRepository, orderRepository(false), recordAuditEvent);

    await useCase.execute("campaign-1", "event-1", { ...updateInput, lotteryName: "Lotería Nacional" }, "super-admin-1");

    expect(eventRepository.update).toHaveBeenCalledWith("event-1", expect.objectContaining({ lotteryName: "Lotería Nacional" }));
  });
});
