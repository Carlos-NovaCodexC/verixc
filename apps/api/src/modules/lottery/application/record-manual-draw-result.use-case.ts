import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException } from "@nestjs/common";
import { EVENT_REPOSITORY, EventRepository } from "../../campaigns/domain/event.repository";
import { EVENT_DRAW_REPOSITORY, EventDrawRepository } from "../domain/event-draw.repository";
import { FinalizeEventDrawUseCase } from "./finalize-event-draw.use-case";

export interface RecordManualDrawResultInput {
  campaignId: string;
  eventId: string;
  winningNumber: string;
  lotteryName: string;
  officialUrl: string;
  screenshotUrl: string | null;
  actorUserId: string;
  ip: string | null;
  userAgent: string | null;
}

@Injectable()
export class RecordManualDrawResultUseCase {
  constructor(
    @Inject(EVENT_REPOSITORY) private readonly eventRepository: EventRepository,
    @Inject(EVENT_DRAW_REPOSITORY) private readonly eventDrawRepository: EventDrawRepository,
    private readonly finalizeEventDraw: FinalizeEventDrawUseCase,
  ) {}

  async execute(input: RecordManualDrawResultInput): Promise<{ winnersCount: number }> {
    const event = await this.eventRepository.findById(input.eventId);
    if (!event || event.campaignId !== input.campaignId) throw new NotFoundException("evento no encontrado");
    if (event.selectionMethod !== "LOTTERY") {
      throw new ConflictException("este evento no usa selección por lotería oficial");
    }
    if (event.status !== "ACTIVA") throw new ConflictException("el evento debe estar ACTIVA");
    if (new Date() < event.eventDate) {
      throw new ConflictException("no se puede registrar el resultado antes de la fecha del evento");
    }
    if (!/^\d+$/.test(input.winningNumber) || input.winningNumber.length !== event.digitCount) {
      throw new BadRequestException(`winningNumber debe tener exactamente ${event.digitCount} dígitos`);
    }

    const existingDraw = await this.eventDrawRepository.findByEventId(input.eventId);
    if (existingDraw?.status === "COMPLETADO") {
      throw new ConflictException("el sorteo de este evento ya fue registrado y no puede modificarse");
    }

    await this.eventDrawRepository.ensureExistsForManualEntry(input.eventId);

    return this.finalizeEventDraw.execute({
      eventId: input.eventId,
      winningNumber: input.winningNumber,
      method: "LOTTERY",
      lotteryName: input.lotteryName,
      officialUrl: input.officialUrl,
      screenshotUrl: input.screenshotUrl,
      eventDeclaredLotteryName: event.lotteryName,
      enteredByUserId: input.actorUserId,
      actorUserId: input.actorUserId,
      ip: input.ip,
      userAgent: input.userAgent,
    });
  }
}
