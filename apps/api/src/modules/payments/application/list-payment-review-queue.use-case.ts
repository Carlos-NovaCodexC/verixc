import { Inject, Injectable } from "@nestjs/common";
import { PAYMENT_REPOSITORY, PaymentRepository, PaymentReviewQueue } from "../domain/payment.repository";

@Injectable()
export class ListPaymentReviewQueueUseCase {
  constructor(@Inject(PAYMENT_REPOSITORY) private readonly paymentRepository: PaymentRepository) {}

  execute(): Promise<PaymentReviewQueue> {
    return this.paymentRepository.listReviewQueue(new Date());
  }
}
