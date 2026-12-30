import { ConflictException, NotFoundException } from "@nestjs/common";
import { EventRepository } from "../domain/event.repository";
import { OrderRepository } from "../../orders/domain/order.repository";
import { RecordAuditEventUseCase } from "../../audit/application/record-audit-event.use-case";
import { DeleteEventUseCase } from "./delete-event.use-case";

const baseEvent = {
  id: "event-1", campaignId: "campaign-1", name: "x", prizeDescription: "x",
  eventDate: new Date(), selectionMethod: "BLOCKCHAIN" as const, digitCount: 3,
  maxBuyersPerNumber: 5, createdAt: new Date(), updatedAt: new Date(),
};

function makeRepository(overrides: Partial<jest.Mocked<EventRepository>> = {}): jest.Mocked<EventRepository> {
  return {
    create: jest.fn(), findById: jest.fn().mockResolvedValue({ ...baseEvent, status: "BORRADOR" }),
    listByCampaign: jest.fn(), update: jest.fn(),
    findDueForBlockchainDraw: jest.fn(), delete: jest.fn(), ...overrides,
  };
}

function makeOrderRepository(overrides: Partial<jest.Mocked<OrderRepository>> = {}): jest.Mocked<OrderRepository> {
  return {
    reserveOrder: jest.fn(), findById: jest.fn(), findByAccessToken: jest.fn(), listByEvent: jest.fn(),
    existsByEvent: jest.fn().mockResolvedValue(false), existsApprovedByEvent: jest.fn(),
    findApprovedByEventAndNumber: jest.fn(), updateStatus: jest.fn(), listNumbersByEvent: jest.fn(),
    findExpiredReserved: jest.fn(), findByContactAndHashTail: jest.fn(), listForExport: jest.fn(), ...overrides,
  };
}

describe("DeleteEventUseCase", () => {
  it("elimina un evento BORRADOR y registra auditoría", async () => {
    const eventRepository = makeRepository();
    const orderRepository = makeOrderRepository();
    const recordAuditEvent = { execute: jest.fn() } as unknown as RecordAuditEventUseCase;
    const useCase = new DeleteEventUseCase(eventRepository, orderRepository, recordAuditEvent);

    await useCase.execute("campaign-1", "event-1", "super-admin-1");

    expect(eventRepository.delete).toHaveBeenCalledWith("event-1");
    expect(recordAuditEvent.execute).toHaveBeenCalledWith(
      expect.objectContaining({ action: "EVENT_DELETED", entityId: "event-1" }),
    );
  });

  it("rechaza con ConflictException si el evento no está en BORRADOR", async () => {
    const eventRepository = makeRepository({ findById: jest.fn().mockResolvedValue({ ...baseEvent, status: "ACTIVA" }) });
    const orderRepository = makeOrderRepository();
    const recordAuditEvent = { execute: jest.fn() } as unknown as RecordAuditEventUseCase;
    const useCase = new DeleteEventUseCase(eventRepository, orderRepository, recordAuditEvent);

    await expect(useCase.execute("campaign-1", "event-1", "actor-1")).rejects.toThrow(ConflictException);
    expect(eventRepository.delete).not.toHaveBeenCalled();
  });

  it("lanza NotFoundException si el evento pertenece a otra campaña", async () => {
    const eventRepository = makeRepository({ findById: jest.fn().mockResolvedValue({ ...baseEvent, campaignId: "otra-campaña", status: "BORRADOR" }) });
    const orderRepository = makeOrderRepository();
    const recordAuditEvent = { execute: jest.fn() } as unknown as RecordAuditEventUseCase;
    const useCase = new DeleteEventUseCase(eventRepository, orderRepository, recordAuditEvent);

    await expect(useCase.execute("campaign-1", "event-1", "actor-1")).rejects.toThrow(NotFoundException);
  });

  // Hallazgo real (verificación en vivo de PaymentsReviewScreen, Módulo 4):
  // un evento BORRADOR con órdenes asociadas tiraba un 500 real (violación
  // de foreign key de Prisma) en vez de un error claro.
  it("rechaza con ConflictException y mensaje claro si el evento tiene órdenes asociadas, sin llamar a delete()", async () => {
    const eventRepository = makeRepository();
    const orderRepository = makeOrderRepository({ existsByEvent: jest.fn().mockResolvedValue(true) });
    const recordAuditEvent = { execute: jest.fn() } as unknown as RecordAuditEventUseCase;
    const useCase = new DeleteEventUseCase(eventRepository, orderRepository, recordAuditEvent);

    await expect(useCase.execute("campaign-1", "event-1", "actor-1")).rejects.toThrow(
      "no se puede eliminar un evento con órdenes asociadas",
    );
    expect(eventRepository.delete).not.toHaveBeenCalled();
    expect(recordAuditEvent.execute).not.toHaveBeenCalled();
  });
});
