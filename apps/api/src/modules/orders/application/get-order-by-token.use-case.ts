import { Inject, Injectable, NotFoundException } from "@nestjs/common";
import { OrderWithNumbers } from "../domain/order";
import { ORDER_REPOSITORY, OrderRepository } from "../domain/order.repository";

@Injectable()
export class GetOrderByTokenUseCase {
  constructor(@Inject(ORDER_REPOSITORY) private readonly orderRepository: OrderRepository) {}

  async execute(accessToken: string): Promise<OrderWithNumbers> {
    const order = await this.orderRepository.findByAccessToken(accessToken);
    if (!order) throw new NotFoundException("orden no encontrada");
    return order;
  }
}
