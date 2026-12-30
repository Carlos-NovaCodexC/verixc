import { Inject, Injectable, NotFoundException } from "@nestjs/common";
import { ORDER_REPOSITORY, OrderRepository } from "../../orders/domain/order.repository";
import { getTokenContractAddress } from "../domain/token-registry";
import { PAYMENT_REPOSITORY, PaymentRepository, PaymentStatusView } from "../domain/payment.repository";

@Injectable()
export class GetPaymentStatusUseCase {
  constructor(
    @Inject(ORDER_REPOSITORY) private readonly orderRepository: OrderRepository,
    @Inject(PAYMENT_REPOSITORY) private readonly paymentRepository: PaymentRepository,
  ) {}

  async execute(accessToken: string): Promise<PaymentStatusView & { tokenContractAddress: string | null }> {
    const order = await this.orderRepository.findByAccessToken(accessToken);
    if (!order) throw new NotFoundException("orden no encontrada");
    const status = await this.paymentRepository.getPaymentStatus(order.id);
    let tokenContractAddress: string | null = null;
    try {
      tokenContractAddress = getTokenContractAddress(order.currency, process.env.BSC_NETWORK === "mainnet" ? "mainnet" : "testnet");
    } catch {
      // Sin contrato configurado la pantalla solo oculta los botones que abren la wallet.
    }
    return { ...status, tokenContractAddress };
  }
}
