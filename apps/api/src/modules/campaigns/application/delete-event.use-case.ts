import { ConflictException, Inject, Injectable, NotFoundException } from "@nestjs/common";
import { RecordAuditEventUseCase } from "../../audit/application/record-audit-event.use-case";
import { ORDER_REPOSITORY, OrderRepository } from "../../orders/domain/order.repository";
import { EVENT_REPOSITORY, EventRepository } from "../domain/event.repository";

@Injectable()
export class DeleteEventUseCase {
  constructor(
    @Inject(EVENT_REPOSITORY) private readonly eventRepository: EventRepository,
    @Inject(ORDER_REPOSITORY) private readonly orderRepository: OrderRepository,
    private readonly recordAuditEvent: RecordAuditEventUseCase,
  ) {}

  async execute(campaignId: string, eventId: string, actorUserId: string): Promise<void> {
    const event = await this.eventRepository.findById(eventId);
    if (!event || event.campaignId !== campaignId) throw new NotFoundException("evento no encontrado");
    if (event.status !== "BORRADOR") {
      throw new ConflictException("solo se puede eliminar un evento en estado BORRADOR");
    }
    // No debería ser alcanzable en uso legítimo (las órdenes solo pueden
    // crearse contra un evento ACTIVA, y ACTIVA nunca vuelve a BORRADOR),
    // pero una orden huérfana dejaría que la excepción cruda de Prisma
    // (foreign key violation) llegara como 500 al cliente en vez de un
    // error claro — verificación explícita en vez de confiar en eso.
    if (await this.orderRepository.existsByEvent(eventId)) {
      throw new ConflictException("no se puede eliminar un evento con órdenes asociadas");
    }

    await this.eventRepository.delete(eventId);

    await this.recordAuditEvent.execute({
      actorUserId,
      action: "EVENT_DELETED",
      entityType: "Event",
      entityId: eventId,
    });
  }
}
