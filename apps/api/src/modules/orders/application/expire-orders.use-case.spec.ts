import { OrderRepository } from "../domain/order.repository";
import { RecordAuditEventUseCase } from "../../audit/application/record-audit-event.use-case";
import { ExpireOrdersUseCase } from "./expire-orders.use-case";

const expiredOrder1 = {
  id: "order-1", accessToken: "t1", eventId: "event-1", publicName: "Ana", whatsapp: "+1",
  telegram: null, quantity: 1, unitPrice: 2, totalValue: 2, payableAmount: null, excessAmount: null, currency: "USDT_BEP20" as const,
  status: "RESERVADA" as const, expiresAt: new Date("2020-01-01"), ip: null, userAgent: null,
  createdAt: new Date(), updatedAt: new Date(),
};
const expiredOrder2 = { ...expiredOrder1, id: "order-2", accessToken: "t2" };

describe("ExpireOrdersUseCase", () => {
  it("marca EXPIRADA cada orden RESERVADA vencida y registra auditoría por cada una", async () => {
    const orderRepository = {
      reserveOrder: jest.fn(), findById: jest.fn(), findByAccessToken: jest.fn(), listByEvent: jest.fn(),
      findExpiredReserved: jest.fn().mockResolvedValue([expiredOrder1, expiredOrder2]),
      updateStatus: jest.fn().mockImplementation(async (id) => ({ ...expiredOrder1, id, status: "EXPIRADA" })),
      listNumbersByEvent: jest.fn(),
    } as unknown as jest.Mocked<OrderRepository>;
    const recordAuditEvent = { execute: jest.fn() } as unknown as RecordAuditEventUseCase;
    const useCase = new ExpireOrdersUseCase(orderRepository, recordAuditEvent);

    const count = await useCase.execute(new Date("2026-01-01"));

    expect(count).toBe(2);
    expect(orderRepository.updateStatus).toHaveBeenCalledWith("order-1", "EXPIRADA");
    expect(orderRepository.updateStatus).toHaveBeenCalledWith("order-2", "EXPIRADA");
    expect(recordAuditEvent.execute).toHaveBeenCalledWith(
      expect.objectContaining({ actorUserId: null, action: "ORDER_EXPIRED", entityId: "order-1" }),
    );
    expect(recordAuditEvent.execute).toHaveBeenCalledWith(
      expect.objectContaining({ actorUserId: null, action: "ORDER_EXPIRED", entityId: "order-2" }),
    );
  });

  it("devuelve 0 sin llamar a updateStatus si no hay órdenes vencidas", async () => {
    const orderRepository = {
      reserveOrder: jest.fn(), findById: jest.fn(), findByAccessToken: jest.fn(), listByEvent: jest.fn(),
      findExpiredReserved: jest.fn().mockResolvedValue([]),
      updateStatus: jest.fn(), listNumbersByEvent: jest.fn(),
    } as unknown as jest.Mocked<OrderRepository>;
    const recordAuditEvent = { execute: jest.fn() } as unknown as RecordAuditEventUseCase;
    const useCase = new ExpireOrdersUseCase(orderRepository, recordAuditEvent);

    expect(await useCase.execute(new Date())).toBe(0);
    expect(orderRepository.updateStatus).not.toHaveBeenCalled();
  });
});
