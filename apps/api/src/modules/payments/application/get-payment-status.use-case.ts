import { Inject, Injectable, NotFoundException } from "@nestjs/common";
import { ORDER_REPOSITORY, OrderRepository } from "../../orders/domain/order.repository";
import { PAYMENT_REPOSITORY, PaymentRepository, PaymentStatusView } from "../domain/payment.repository";

@Injectable()
export class GetPaymentStatusUseCase {
  constructor(
    @Inject(ORDER_REPOSITORY) private readonly orderRepository: OrderRepository,
    @Inject(PAYMENT_REPOSITORY) private readonly paymentRepository: PaymentRepository,
  ) {}

  async execute(accessToken: string): Promise<PaymentStatusView> {
    const order = await this.orderRepository.findByAccessToken(accessToken);
    if (!order) throw new NotFoundException("orden no encontrada");
    return this.paymentRepository.getPaymentStatus(order.id);
  }
}
