import { Inject, Injectable } from "@nestjs/common";
import { Cron, CronExpression } from "@nestjs/schedule";
import { FreezeEventUseCase } from "../application/freeze-event.use-case";
import { EVENT_FREEZE_REPOSITORY, EventFreezeRepository } from "../domain/event-freeze.repository";

/** Cada minuto congela los eventos (regla A+B) que ya llegaron a T - 10 min. */
@Injectable()
export class EventFreezeScheduler {
  constructor(
    @Inject(EVENT_FREEZE_REPOSITORY) private readonly freezeRepository: EventFreezeRepository,
    private readonly freezeEvent: FreezeEventUseCase,
  ) {}

  @Cron(CronExpression.EVERY_MINUTE)
  async sweep(): Promise<void> {
    const now = new Date();
    const ids = await this.freezeRepository.findEventIdsDueForFreeze(now);
    for (const id of ids) {
      try {
        await this.freezeEvent.execute(id, now);
      } catch (error) {
        console.error(`Error congelando el evento ${id}:`, error);
      }
    }
  }
}
