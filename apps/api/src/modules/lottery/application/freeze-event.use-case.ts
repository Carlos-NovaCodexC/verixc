import { Inject, Injectable, Logger } from "@nestjs/common";
import { RecordAuditEventUseCase } from "../../audit/application/record-audit-event.use-case";
import { EVENT_REPOSITORY, EventRepository } from "../../campaigns/domain/event.repository";
import { GetOrGenerateEventAuditReportUseCase } from "../../public-audit/application/get-or-generate-event-audit-report.use-case";
import { computeSalesTimeline } from "../domain/draw-rule-ab";
import { EventDateChangedError, EventFreeze } from "../domain/event-freeze";
import { EVENT_FREEZE_REPOSITORY, EventFreezeRepository } from "../domain/event-freeze.repository";

// El cron corre cada minuto: hasta 2 min de retraso es normal; más que eso fue una caída del servidor.
const LATE_FREEZE_TOLERANCE_MS = 2 * 60_000;

@Injectable()
export class FreezeEventUseCase {
  private readonly logger = new Logger(FreezeEventUseCase.name);

  constructor(
    @Inject(EVENT_REPOSITORY) private readonly eventRepository: EventRepository,
    @Inject(EVENT_FREEZE_REPOSITORY) private readonly freezeRepository: EventFreezeRepository,
    private readonly recordAuditEvent: RecordAuditEventUseCase,
    private readonly getOrGenerateReport: GetOrGenerateEventAuditReportUseCase,
  ) {}

  async execute(eventId: string, now: Date = new Date()): Promise<EventFreeze | null> {
    const event = await this.eventRepository.findById(eventId);
    if (!event || event.status !== "ACTIVA" || event.drawRuleVersion < 2) return null;

    const existing = await this.freezeRepository.findByEventId(eventId);
    if (existing) return existing;

    const { closeAt, freezeAt } = computeSalesTimeline(event.eventDate, event.salesCutoffMinutes);
    if (now.getTime() < freezeAt.getTime()) return null;

    const lateFreeze = now.getTime() - freezeAt.getTime() > LATE_FREEZE_TOLERANCE_MS;
    let freeze: EventFreeze;
    try {
      freeze = await this.freezeRepository.freeze(eventId, { freezeAt, closeAt, lateFreeze });
    } catch (error) {
      // El sorteo se pospuso justo ahora: el próximo ciclo recalcula con la nueva fecha.
      if (error instanceof EventDateChangedError) return null;
      throw error;
    }

    await this.recordAuditEvent.execute({
      actorUserId: null, action: "EVENT_FROZEN", entityType: "Event", entityId: eventId, ip: null, userAgent: null,
      metadata: {
        numbersCount: freeze.numbers.length, numbersSha256: freeze.numbersSha256,
        approvedOrdersCount: freeze.approvedOrdersCount, excludedOrdersCount: freeze.excludedOrdersCount,
        freezeAt: freezeAt.toISOString(), closeAt: closeAt.toISOString(), lateFreeze,
      },
    });

    try {
      // Publica el PDF oficial y su SHA256 antes de T.
      await this.getOrGenerateReport.execute(eventId);
    } catch (error) {
      this.logger.error(`No se pudo generar el PDF oficial del evento ${eventId}: ${String(error)}`);
    }
    return freeze;
  }
}
