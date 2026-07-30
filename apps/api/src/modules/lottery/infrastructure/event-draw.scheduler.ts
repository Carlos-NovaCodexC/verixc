import { Inject, Injectable } from "@nestjs/common";
import { Cron, CronExpression } from "@nestjs/schedule";
import { EVENT_REPOSITORY, EventRepository } from "../../campaigns/domain/event.repository";
import { RunEventDrawUseCase } from "../application/run-event-draw.use-case";

@Injectable()
export class EventDrawScheduler {
  constructor(
    private readonly runEventDraw: RunEventDrawUseCase,
    @Inject(EVENT_REPOSITORY) private readonly eventRepository: EventRepository,
  ) {}

  @Cron(CronExpression.EVERY_MINUTE)
  async sweep(): Promise<void> {
    const candidates = await this.eventRepository.findDueForBlockchainDraw(new Date());
    for (const event of candidates) {
      try {
        await this.runEventDraw.execute(event.id);
      } catch (error) {
        // Aislamiento por evento — a diferencia de ExpireOrdersScheduler
        // (Módulo 3), aquí un RPC caído en un evento no debe frenar el
        // procesamiento de los demás en el mismo tick (mayor riesgo real).
        console.error(`Error procesando sorteo del evento ${event.id}:`, error);
      }
    }
  }
}
