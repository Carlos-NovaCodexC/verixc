import { ConflictException, Inject, Injectable, NotFoundException } from "@nestjs/common";
import { RecordAuditEventUseCase } from "../../audit/application/record-audit-event.use-case";
import { canTransitionOrderStatus, Order } from "../domain/order";
import { ORDER_REPOSITORY, OrderRepository } from "../domain/order.repository";

@Injectable()
export class CancelOrderUseCase {
  constructor(
    @Inject(ORDER_REPOSITORY) private readonly orderRepository: OrderRepository,
    private readonly recordAuditEvent: RecordAuditEventUseCase,
  ) {}

  async execute(orderId: string, actorUserId: string): Promise<Order> {
    const order = await this.orderRepository.findById(orderId);
    if (!order) throw new NotFoundException("orden no encontrada");
    if (!canTransitionOrderStatus(order.status, "CANCELADA")) {
      throw new ConflictException(`no se puede cancelar una orden en estado ${order.status}`);
    }

    const updated = await this.orderRepository.updateStatus(orderId, "CANCELADA");

    await this.recordAuditEvent.execute({
      actorUserId,
      action: "ORDER_CANCELLED",
      entityType: "Order",
      entityId: orderId,
    });

    return updated;
  }
}
