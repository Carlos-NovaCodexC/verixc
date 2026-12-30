import { Inject, Injectable } from "@nestjs/common";
import { EVENT_POSTPONEMENT_REPOSITORY, EventPostponementRepository } from "../domain/event-postponement.repository";

export interface PublicPostponement { previousDate: string; newDate: string; reason: string; postponedAt: string }

/** Lista pública de aplazamientos: fechas y motivo, sin datos de quién lo hizo. */
@Injectable()
export class ListPostponementsUseCase {
  constructor(@Inject(EVENT_POSTPONEMENT_REPOSITORY) private readonly repository: EventPostponementRepository) {}

  async execute(eventId: string): Promise<PublicPostponement[]> {
    const rows = await this.repository.listByEvent(eventId);
    return rows.map((r) => ({
      previousDate: r.previousDate.toISOString(), newDate: r.newDate.toISOString(), reason: r.reason, postponedAt: r.createdAt.toISOString(),
    }));
  }
}
