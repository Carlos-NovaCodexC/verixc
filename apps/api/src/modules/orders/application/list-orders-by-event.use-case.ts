import { Inject, Injectable } from "@nestjs/common";
import { Order } from "../domain/order";
import { ORDER_REPOSITORY, OrderRepository } from "../domain/order.repository";

@Injectable()
export class ListOrdersByEventUseCase {
  constructor(@Inject(ORDER_REPOSITORY) private readonly orderRepository: OrderRepository) {}

  execute(eventId: string): Promise<Order[]> {
    return this.orderRepository.listByEvent(eventId);
  }
}
