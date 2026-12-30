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
    process.env.BSC_NETWORK = "testnet";
    process.env.BSC_USDT_CONTRACT_ADDRESS_TESTNET = "0x55d398326f99059fF775485246999027B3197955";
    expect(await useCase.execute("token-1")).toEqual({ ...status, tokenContractAddress: "0x55d398326f99059fF775485246999027B3197955" });
    expect(paymentRepository.getPaymentStatus).toHaveBeenCalledWith("order-1");
  });

  it("si falta configurar el contrato del token, devuelve null (la pantalla oculta los botones de wallet)", async () => {
    const orderRepository = { findByAccessToken: jest.fn().mockResolvedValue({ ...baseOrder, currency: "USDC_BEP20" }) } as unknown as jest.Mocked<OrderRepository>;
    const paymentRepository = { getPaymentStatus: jest.fn().mockResolvedValue({ orderStatus: "RESERVADA" }) } as unknown as jest.Mocked<PaymentRepository>;
    delete process.env.BSC_USDC_CONTRACT_ADDRESS_TESTNET;
    process.env.BSC_NETWORK = "testnet";
    const result = await new GetPaymentStatusUseCase(orderRepository, paymentRepository).execute("t");
    expect(result.tokenContractAddress).toBeNull();
  });
});
