import { Inject, Injectable } from "@nestjs/common";
import { RecordAuditEventUseCase } from "../../audit/application/record-audit-event.use-case";
import { ORDER_REPOSITORY, OrderRepository } from "../domain/order.repository";

@Injectable()
export class ExpireOrdersUseCase {
  constructor(
    @Inject(ORDER_REPOSITORY) private readonly orderRepository: OrderRepository,
    private readonly recordAuditEvent: RecordAuditEventUseCase,
  ) {}

  async execute(now: Date = new Date()): Promise<number> {
    const expired = await this.orderRepository.findExpiredReserved(now);

    for (const order of expired) {
      await this.orderRepository.updateStatus(order.id, "EXPIRADA");
      await this.recordAuditEvent.execute({
        actorUserId: null,
        action: "ORDER_EXPIRED",
        entityType: "Order",
        entityId: order.id,
      });
    }

    return expired.length;
  }
}
