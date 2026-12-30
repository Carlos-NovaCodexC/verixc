import { BadRequestException, ConflictException, NotFoundException } from "@nestjs/common";
import { OrderRepository } from "../../orders/domain/order.repository";
import { PaymentRepository } from "../domain/payment.repository";
import { RecordAuditEventUseCase } from "../../audit/application/record-audit-event.use-case";
import { ReviewPaymentUseCase } from "./review-payment.use-case";

const baseOrder = {
  id: "order-1", accessToken: "token-1", eventId: "event-1", publicName: "Ana",
  whatsapp: "+1", telegram: null, email: null, quantity: 1, unitPrice: 10, totalValue: 10, payableAmount: null, excessAmount: null,
  currency: "USDT_BEP20" as const, status: "REQUIERE_REVISION" as const, expiresAt: new Date(),
  ip: null, userAgent: null, createdAt: new Date(), updatedAt: new Date(), numbers: [],
};

function makeDeps() {
  const orderRepository = {
    reserveOrder: jest.fn(), findById: jest.fn().mockResolvedValue(baseOrder), findByAccessToken: jest.fn(),
    listByEvent: jest.fn(), updateStatus: jest.fn(), listNumbersByEvent: jest.fn(), findExpiredReserved: jest.fn(),
  } as unknown as jest.Mocked<OrderRepository>;
  const paymentRepository = {
    incrementSubmissionAttempts: jest.fn(), recordPaymentSubmission: jest.fn(), recordLatePaymentSubmission: jest.fn(),
    finalizePaymentDecision: jest.fn().mockResolvedValue(true), reviewPayment: jest.fn().mockResolvedValue(true), approveReviewedPayment: jest.fn().mockResolvedValue({ status: "approved" }),
    listReviewQueue: jest.fn(), listRefundQueue: jest.fn(), getPaymentStatus: jest.fn(),
  } as jest.Mocked<PaymentRepository>;
  const recordAuditEvent = { execute: jest.fn() } as unknown as RecordAuditEventUseCase;
  return { orderRepository, paymentRepository, recordAuditEvent };
}

const validInput = { orderId: "order-1", decision: "APROBADA" as const, note: null, actorUserId: "actor-1", ip: "1.2.3.4", userAgent: "vitest" };

describe("ReviewPaymentUseCase", () => {
  it("lanza NotFoundException si la orden no existe", async () => {
    const deps = makeDeps();
    deps.orderRepository.findById.mockResolvedValue(null);
    const useCase = new ReviewPaymentUseCase(deps.orderRepository, deps.paymentRepository, deps.recordAuditEvent);
    await expect(useCase.execute(validInput)).rejects.toThrow(NotFoundException);
  });

  it.each(["RESERVADA", "APROBADA", "CANCELADA", "EXPIRADA"] as const)(
    "lanza ConflictException si la orden está %s (no admite revisión manual)",
    async (status) => {
      const deps = makeDeps();
      deps.orderRepository.findById.mockResolvedValue({ ...baseOrder, status });
      const useCase = new ReviewPaymentUseCase(deps.orderRepository, deps.paymentRepository, deps.recordAuditEvent);
      await expect(useCase.execute(validInput)).rejects.toThrow(ConflictException);
    },
  );

  it("lanza BadRequestException si se rechaza sin nota", async () => {
    const deps = makeDeps();
    const useCase = new ReviewPaymentUseCase(deps.orderRepository, deps.paymentRepository, deps.recordAuditEvent);
    await expect(useCase.execute({ ...validInput, decision: "RECHAZADA", note: null })).rejects.toThrow(
      BadRequestException,
    );
    expect(deps.paymentRepository.reviewPayment).not.toHaveBeenCalled();
  });

  it("aplica el override, registra auditoría con el estado anterior/nuevo y la nota", async () => {
    const deps = makeDeps();
    const useCase = new ReviewPaymentUseCase(deps.orderRepository, deps.paymentRepository, deps.recordAuditEvent);
    await useCase.execute({ ...validInput, decision: "RECHAZADA", note: "hash inválido tras revisión manual" });
    expect(deps.paymentRepository.reviewPayment).toHaveBeenCalledWith("order-1", "RECHAZADA", "hash inválido tras revisión manual");
    expect(deps.recordAuditEvent.execute).toHaveBeenCalledWith(
      expect.objectContaining({
        actorUserId: "actor-1", action: "PAYMENT_MANUALLY_REVIEWED", entityType: "Order", entityId: "order-1",
        metadata: { from: "REQUIERE_REVISION", to: "RECHAZADA", note: "hash inválido tras revisión manual" },
      }),
    );
  });

  describe("aprobación manual con números ya tomados", () => {
    it("aprueba solo si los números siguen libres (usa la aprobación transaccional)", async () => {
      const deps = makeDeps();
      await new ReviewPaymentUseCase(deps.orderRepository, deps.paymentRepository, deps.recordAuditEvent).execute(validInput);
      expect(deps.paymentRepository.approveReviewedPayment).toHaveBeenCalledWith("order-1", null);
      expect(deps.paymentRepository.reviewPayment).not.toHaveBeenCalled();
    });

    it("si algún número ya fue tomado: no aprueba, avisa claro al operador (409) y deja constancia en auditoría", async () => {
      const deps = makeDeps();
      deps.paymentRepository.approveReviewedPayment.mockResolvedValue({ status: "numbers-taken", numbers: [5, 9] });
      const useCase = new ReviewPaymentUseCase(deps.orderRepository, deps.paymentRepository, deps.recordAuditEvent);
      await expect(useCase.execute(validInput)).rejects.toThrow(/números 5, 9 ya fueron tomados.*devoluciones/);
      expect(deps.recordAuditEvent.execute).toHaveBeenCalledWith(expect.objectContaining({ action: "PAYMENT_APPROVAL_BLOCKED_NUMBERS_TAKEN" }));
    });
  });
});
