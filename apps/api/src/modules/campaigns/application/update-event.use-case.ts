import { ConflictException, Inject, Injectable, NotFoundException } from "@nestjs/common";
import { RecordAuditEventUseCase } from "../../audit/application/record-audit-event.use-case";
import { ORDER_REPOSITORY, OrderRepository } from "../../orders/domain/order.repository";
import {
  Event, findChangedLockedFields, PrizeCurrency, SelectionMethod, validateDigitCount, validateMaxBuyersPerNumber, validateSalesCutoffMinutes,
} from "../domain/event";
import { EVENT_REPOSITORY, EventRepository } from "../domain/event.repository";

export interface UpdateEventInput {
  name: string;
  prizeDescription: string;
  eventDate: Date;
  selectionMethod: SelectionMethod;
  digitCount: number;
  maxBuyersPerNumber: number;
  numberPrice: number;
  salesCutoffMinutes: number;
  lotteryName: string | null;
  prizeAmount: string;
  prizeCurrency: PrizeCurrency;
}

@Injectable()
export class UpdateEventUseCase {
  constructor(
    @Inject(EVENT_REPOSITORY) private readonly eventRepository: EventRepository,
    @Inject(ORDER_REPOSITORY) private readonly orderRepository: OrderRepository,
    private readonly recordAuditEvent: RecordAuditEventUseCase,
  ) {}

  async execute(campaignId: string, eventId: string, input: UpdateEventInput, actorUserId: string): Promise<Event> {
    const existing = await this.eventRepository.findById(eventId);
    if (!existing || existing.campaignId !== campaignId) throw new NotFoundException("evento no encontrado");

    // Integridad: desde la primera orden aprobada, los campos críticos no se pueden tocar.
    if (await this.orderRepository.existsApprovedByEvent(eventId)) {
      const changed = findChangedLockedFields(existing, input);
      if (changed.length > 0) {
        await this.recordAuditEvent.execute({
          actorUserId, action: "EVENT_UPDATE_BLOCKED", entityType: "Event", entityId: eventId, metadata: { fields: changed },
        });
        throw new ConflictException(
          `El evento ya tiene órdenes aprobadas: no se pueden modificar ${changed.join(", ")}`,
        );
      }
    }

    validateDigitCount(input.digitCount);
    validateMaxBuyersPerNumber(input.maxBuyersPerNumber);
    if (existing.drawRuleVersion >= 2) validateSalesCutoffMinutes(input.salesCutoffMinutes);

    const updated = await this.eventRepository.update(eventId, input);

    await this.recordAuditEvent.execute({
      actorUserId,
      action: "EVENT_UPDATED",
      entityType: "Event",
      entityId: eventId,
    });

    return updated;
  }
}
