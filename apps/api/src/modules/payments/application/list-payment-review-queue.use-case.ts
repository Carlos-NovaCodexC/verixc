import { Inject, Injectable } from "@nestjs/common";
import { PAYMENT_REPOSITORY, PaymentRepository, PaymentReviewQueue, RefundQueueRow } from "../domain/payment.repository";

@Injectable()
export class ListPaymentReviewQueueUseCase {
  constructor(@Inject(PAYMENT_REPOSITORY) private readonly paymentRepository: PaymentRepository) {}

  execute(): Promise<PaymentReviewQueue> {
    return this.paymentRepository.listReviewQueue(new Date());
  }
}

@Injectable()
export class ListRefundQueueUseCase {
  constructor(@Inject(PAYMENT_REPOSITORY) private readonly paymentRepository: PaymentRepository) {}

  execute(): Promise<RefundQueueRow[]> {
    return this.paymentRepository.listRefundQueue();
  }
}
