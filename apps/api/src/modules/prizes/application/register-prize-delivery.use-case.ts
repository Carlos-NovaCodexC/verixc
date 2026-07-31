import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException } from "@nestjs/common";
import { ethers } from "ethers";
import { RecordAuditEventUseCase } from "../../audit/application/record-audit-event.use-case";
import { EVENT_REPOSITORY, EventRepository } from "../../campaigns/domain/event.repository";
import { PrizeDelivery } from "../domain/prize-delivery";
import { PRIZE_DELIVERY_REPOSITORY, PrizeDeliveryRepository } from "../domain/prize-delivery.repository";
import { EVENT_DRAW_WINNER_LIST_REPOSITORY, EventDrawWinnerListRepository } from "../domain/event-draw-winner-list.repository";

export interface RegisterPrizeDeliveryInput {
  campaignId: string;
  eventId: string;
  eventDrawWinnerId: string;
  destinationWallet: string;
  deliveryTxHash: string;
  deliveredAt: Date;
  actorUserId: string;
  ip: string | null;
  userAgent: string | null;
}

@Injectable()
export class RegisterPrizeDeliveryUseCase {
  constructor(
    @Inject(EVENT_REPOSITORY) private readonly eventRepository: EventRepository,
    @Inject(EVENT_DRAW_WINNER_LIST_REPOSITORY) private readonly winnerListRepository: EventDrawWinnerListRepository,
    @Inject(PRIZE_DELIVERY_REPOSITORY) private readonly prizeDeliveryRepository: PrizeDeliveryRepository,
    private readonly recordAuditEvent: RecordAuditEventUseCase,
  ) {}

  async execute(input: RegisterPrizeDeliveryInput): Promise<PrizeDelivery> {
    const event = await this.eventRepository.findById(input.eventId);
    if (!event || event.campaignId !== input.campaignId) throw new NotFoundException("evento no encontrado");

    const winner = await this.winnerListRepository.findById(input.eventDrawWinnerId);
    if (!winner || winner.eventId !== input.eventId) throw new NotFoundException("ganador no encontrado");

    if (!ethers.isAddress(input.destinationWallet)) throw new BadRequestException("dirección de wallet destino inválida");

    const existing = await this.prizeDeliveryRepository.findByEventDrawWinnerId(input.eventDrawWinnerId);
    if (existing) throw new ConflictException("ya se registró la entrega de este premio y no puede modificarse");

    const created = await this.prizeDeliveryRepository.create({
      eventDrawWinnerId: input.eventDrawWinnerId,
      destinationWallet: ethers.getAddress(input.destinationWallet),
      deliveryTxHash: input.deliveryTxHash,
      deliveredAt: input.deliveredAt,
      registeredByUserId: input.actorUserId,
    });

    await this.recordAuditEvent.execute({
      actorUserId: input.actorUserId, action: "PRIZE_DELIVERY_REGISTERED", entityType: "Event", entityId: input.eventId,
      ip: input.ip, userAgent: input.userAgent,
      metadata: {
        eventDrawWinnerId: input.eventDrawWinnerId, orderId: winner.orderId,
        destinationWallet: created.destinationWallet, deliveryTxHash: created.deliveryTxHash,
        deliveredAt: created.deliveredAt.toISOString(),
      },
    });

    return created;
  }
}
