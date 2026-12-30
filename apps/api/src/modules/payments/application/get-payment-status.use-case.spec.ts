import { NotFoundException } from "@nestjs/common";
import { OrderRepository } from "../../orders/domain/order.repository";
import { PaymentRepository, PaymentStatusView } from "../domain/payment.repository";
import { GetPaymentStatusUseCase } from "./get-payment-status.use-case";

const baseOrder = {
  id: "order-1", accessToken: "token-1", eventId: "event-1", publicName: "Ana",
  whatsapp: "+1", telegram: null, email: null, quantity: 1, unitPrice: 2, totalValue: 2, payableAmount: null, excessAmount: null,
  currency: "USDT_BEP20" as const, status: "APROBADA" as const, expiresAt: new Date(),
  ip: null, userAgent: null, createdAt: new Date(), updatedAt: new Date(), numbers: [],
};

describe("GetPaymentStatusUseCase", () => {
  it("lanza NotFoundException si la orden no existe", async () => {
    const orderRepository = {
      reserveOrder: jest.fn(), findById: jest.fn(), findByAccessToken: jest.fn().mockResolvedValue(null),
      listByEvent: jest.fn(), updateStatus: jest.fn(), listNumbersByEvent: jest.fn(), findExpiredReserved: jest.fn(),
    } as unknown as jest.Mocked<OrderRepository>;
    const paymentRepository = { getPaymentStatus: jest.fn() } as unknown as jest.Mocked<PaymentRepository>;
    const useCase = new GetPaymentStatusUseCase(orderRepository, paymentRepository);
    await expect(useCase.execute("token-inexistente")).rejects.toThrow(NotFoundException);
  });

  it("devuelve el estado de pago de la orden encontrada por accessToken", async () => {
    const orderRepository = {
      reserveOrder: jest.fn(), findById: jest.fn(), findByAccessToken: jest.fn().mockResolvedValue(baseOrder),
      listByEvent: jest.fn(), updateStatus: jest.fn(), listNumbersByEvent: jest.fn(), findExpiredReserved: jest.fn(),
    } as unknown as jest.Mocked<OrderRepository>;
    const status: PaymentStatusView = {
      orderStatus: "APROBADA", paymentTxHash: "0xhash", paymentAmountReceived: 2.5, payableAmount: null, excessAmount: null,
      staffReviewNote: null, paymentRejectionReason: null,
      receivingWalletAddress: "0xWallet0000000000000000000000000000000",
    };
    const paymentRepository = { getPaymentStatus: jest.fn().mockResolvedValue(status) } as unknown as jest.Mocked<PaymentRepository>;
    const useCase = new GetPaymentStatusUseCase(orderRepository, paymentRepository);
    expect(await useCase.execute("token-1")).toBe(status);
    expect(paymentRepository.getPaymentStatus).toHaveBeenCalledWith("order-1");
  });
});
