import { Inject, Injectable, NotFoundException } from "@nestjs/common";
import { RecordAuditEventUseCase } from "../../audit/application/record-audit-event.use-case";
import { EVENT_POSTPONEMENT_REPOSITORY, EventPostponementRepository } from "../domain/event-postponement.repository";
import { translateRuleError } from "./postpone-event.use-case";

@Injectable()
export class RequestPostponementRefundUseCase {
  constructor(
    @Inject(EVENT_POSTPONEMENT_REPOSITORY) private readonly repository: EventPostponementRepository,
    private readonly recordAuditEvent: RecordAuditEventUseCase,
  ) {}

  /** La persona (con el enlace de su orden) pide su devolución tras un aplazamiento, hasta antes del congelamiento. */
  async execute(accessToken: string, ip: string | null, userAgent: string | null): Promise<{ ok: true }> {
    let result: Awaited<ReturnType<EventPostponementRepository["requestRefund"]>>;
    try {
      result = await this.repository.requestRefund({ accessToken, now: new Date() });
    } catch (error) {
      translateRuleError(error);
    }
    if (!result) throw new NotFoundException("orden no encontrada");
    await this.recordAuditEvent.execute({
      actorUserId: null, action: "ORDER_REFUND_REQUESTED_POSTPONEMENT", entityType: "Order", entityId: result.orderId,
      ip, userAgent, metadata: { eventId: result.eventId },
    });
    return { ok: true };
  }
}
