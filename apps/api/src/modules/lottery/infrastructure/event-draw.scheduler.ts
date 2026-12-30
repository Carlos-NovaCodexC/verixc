import { Inject, Injectable } from "@nestjs/common";
import { Cron, CronExpression } from "@nestjs/schedule";
import { EVENT_REPOSITORY, EventRepository } from "../../campaigns/domain/event.repository";
import { RunEventDrawAbUseCase } from "../application/run-event-draw-ab.use-case";
import { RunEventDrawUseCase } from "../application/run-event-draw.use-case";

@Injectable()
export class EventDrawScheduler {
  constructor(
    private readonly runEventDraw: RunEventDrawUseCase,
    @Inject(EVENT_REPOSITORY) private readonly eventRepository: EventRepository,
    private readonly runEventDrawAb: RunEventDrawAbUseCase,
  ) {}

  @Cron(CronExpression.EVERY_MINUTE)
  async sweep(): Promise<void> {
    const candidates = await this.eventRepository.findDueForBlockchainDraw(new Date());
    for (const event of candidates) {
      try {
        // Regla original (v1) o regla A+B (v2): cada evento se sortea con la regla con la que se publicó.
        if (event.drawRuleVersion >= 2) await this.runEventDrawAb.execute(event.id);
        else await this.runEventDraw.execute(event.id);
      } catch (error) {
        // Aislamiento por evento — a diferencia de ExpireOrdersScheduler
        // (Módulo 3), aquí un RPC caído en un evento no debe frenar el
        // procesamiento de los demás en el mismo tick (mayor riesgo real).
        console.error(`Error procesando sorteo del evento ${event.id}:`, error);
      }
    }
  }
}
