import { ConflictException, NotFoundException } from "@nestjs/common";
import { OrderRepository } from "../domain/order.repository";
import { RecordAuditEventUseCase } from "../../audit/application/record-audit-event.use-case";
import { CancelOrderUseCase } from "./cancel-order.use-case";

const baseOrder = {
  id: "order-1", accessToken: "token-1", eventId: "event-1", publicName: "Ana", whatsapp: "+50688887777",
  telegram: null, quantity: 1, unitPrice: 2, totalValue: 2, payableAmount: null, excessAmount: null, currency: "USDT_BEP20" as const,
  expiresAt: new Date(Date.now() + 60_000), ip: null, userAgent: null, createdAt: new Date(), updatedAt: new Date(),
};

function makeRepository(overrides: Partial<jest.Mocked<OrderRepository>> = {}): jest.Mocked<OrderRepository> {
  return {
    reserveOrder: jest.fn(), findById: jest.fn(), findByAccessToken: jest.fn(), listByEvent: jest.fn(),
    updateStatus: jest.fn().mockResolvedValue({ ...baseOrder, status: "CANCELADA" }),
    listNumbersByEvent: jest.fn(), findExpiredReserved: jest.fn(),
    ...overrides,
  } as unknown as jest.Mocked<OrderRepository>;
}

describe("CancelOrderUseCase", () => {
  it("cancela una orden RESERVADA y registra auditoría", async () => {
    const orderRepository = makeRepository({
      findById: jest.fn().mockResolvedValue({ ...baseOrder, status: "RESERVADA", numbers: [] }),
    });
    const recordAuditEvent = { execute: jest.fn() } as unknown as RecordAuditEventUseCase;
    const useCase = new CancelOrderUseCase(orderRepository, recordAuditEvent);

    const result = await useCase.execute("order-1", "super-admin-1");

    expect(result.status).toBe("CANCELADA");
    expect(orderRepository.updateStatus).toHaveBeenCalledWith("order-1", "CANCELADA");
    expect(recordAuditEvent.execute).toHaveBeenCalledWith(
      expect.objectContaining({ actorUserId: "super-admin-1", action: "ORDER_CANCELLED", entityId: "order-1" }),
    );
  });

  it("lanza NotFoundException si la orden no existe", async () => {
    const orderRepository = makeRepository({ findById: jest.fn().mockResolvedValue(null) });
    const recordAuditEvent = { execute: jest.fn() } as unknown as RecordAuditEventUseCase;
    const useCase = new CancelOrderUseCase(orderRepository, recordAuditEvent);
    await expect(useCase.execute("no-existe", "actor-1")).rejects.toThrow(NotFoundException);
  });

  it("lanza ConflictException si la orden no está RESERVADA", async () => {
    const orderRepository = makeRepository({
      findById: jest.fn().mockResolvedValue({ ...baseOrder, status: "EXPIRADA", numbers: [] }),
    });
    const recordAuditEvent = { execute: jest.fn() } as unknown as RecordAuditEventUseCase;
    const useCase = new CancelOrderUseCase(orderRepository, recordAuditEvent);
    await expect(useCase.execute("order-1", "actor-1")).rejects.toThrow(ConflictException);
    expect(orderRepository.updateStatus).not.toHaveBeenCalled();
  });
});
