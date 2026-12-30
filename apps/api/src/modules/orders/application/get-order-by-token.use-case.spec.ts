import { NotFoundException } from "@nestjs/common";
import { OrderRepository } from "../domain/order.repository";
import { GetOrderByTokenUseCase } from "./get-order-by-token.use-case";

const order = {
  id: "order-1", accessToken: "token-1", eventId: "event-1", publicName: "Ana", whatsapp: "+1",
  telegram: null, quantity: 1, unitPrice: 2, totalValue: 2, payableAmount: null, excessAmount: null, currency: "USDT_BEP20" as const,
  status: "RESERVADA" as const, expiresAt: new Date(), ip: null, userAgent: null,
  createdAt: new Date(), updatedAt: new Date(), numbers: [{ number: 10 }],
};

describe("GetOrderByTokenUseCase", () => {
  it("devuelve la orden si el token existe", async () => {
    const orderRepository = {
      reserveOrder: jest.fn(), findById: jest.fn(), findByAccessToken: jest.fn().mockResolvedValue(order),
      listByEvent: jest.fn(), updateStatus: jest.fn(), listNumbersByEvent: jest.fn(), findExpiredReserved: jest.fn(),
    } as unknown as jest.Mocked<OrderRepository>;

    const useCase = new GetOrderByTokenUseCase(orderRepository);
    expect(await useCase.execute("token-1")).toBe(order);
  });

  it("lanza NotFoundException si el token no existe", async () => {
    const orderRepository = {
      reserveOrder: jest.fn(), findById: jest.fn(), findByAccessToken: jest.fn().mockResolvedValue(null),
      listByEvent: jest.fn(), updateStatus: jest.fn(), listNumbersByEvent: jest.fn(), findExpiredReserved: jest.fn(),
    } as unknown as jest.Mocked<OrderRepository>;

    const useCase = new GetOrderByTokenUseCase(orderRepository);
    await expect(useCase.execute("no-existe")).rejects.toThrow(NotFoundException);
  });
});
