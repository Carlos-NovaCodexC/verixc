import { PaymentRepository, PaymentReviewQueue } from "../domain/payment.repository";
import { ListPaymentReviewQueueUseCase } from "./list-payment-review-queue.use-case";

describe("ListPaymentReviewQueueUseCase", () => {
  it("delega en PaymentRepository.listReviewQueue y devuelve los tres grupos", async () => {
    const queue: PaymentReviewQueue = { requiresReview: [], recentlyRejected: [], stalePendingVerification: [] };
    const paymentRepository = {
      incrementSubmissionAttempts: jest.fn(), recordPaymentSubmission: jest.fn(), recordLatePaymentSubmission: jest.fn(),
      finalizePaymentDecision: jest.fn().mockResolvedValue(true), reviewPayment: jest.fn().mockResolvedValue(true), approveReviewedPayment: jest.fn().mockResolvedValue({ status: "approved" }),
      listReviewQueue: jest.fn().mockResolvedValue(queue), getPaymentStatus: jest.fn(), listRefundQueue: jest.fn(),
    } as jest.Mocked<PaymentRepository>;

    const useCase = new ListPaymentReviewQueueUseCase(paymentRepository);
    const result = await useCase.execute();

    expect(result).toBe(queue);
    expect(paymentRepository.listReviewQueue).toHaveBeenCalledWith(expect.any(Date));
  });
});
