import { Inject, Injectable, NotFoundException } from "@nestjs/common";
import { EVENT_REPOSITORY, EventRepository } from "../../campaigns/domain/event.repository";
import { isHoldingNumber, OrderStatus } from "../domain/order";
import { ORDER_REPOSITORY, OrderRepository } from "../domain/order.repository";

@Injectable()
export class GetAvailableNumbersUseCase {
  constructor(
    @Inject(ORDER_REPOSITORY) private readonly orderRepository: OrderRepository,
    @Inject(EVENT_REPOSITORY) private readonly eventRepository: EventRepository,
  ) {}

  async execute(eventId: string): Promise<number[]> {
    const event = await this.eventRepository.findById(eventId);
    if (!event) throw new NotFoundException("evento no encontrado");

    const rows = await this.orderRepository.listNumbersByEvent(eventId);
    const now = new Date();
    const holdingCounts = new Map<number, number>();

    for (const row of rows) {
      if (!isHoldingNumber({ status: row.orderStatus as OrderStatus, expiresAt: row.orderExpiresAt }, now)) continue;
      holdingCounts.set(row.number, (holdingCounts.get(row.number) ?? 0) + 1);
    }

    return [...holdingCounts.entries()]
      .filter(([, count]) => count >= event.maxBuyersPerNumber)
      .map(([number]) => number);
  }
}
