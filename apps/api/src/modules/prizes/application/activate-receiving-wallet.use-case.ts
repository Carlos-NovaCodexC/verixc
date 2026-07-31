import { Inject, Injectable, NotFoundException } from "@nestjs/common";
import { RecordAuditEventUseCase } from "../../audit/application/record-audit-event.use-case";
import { NOTIFICATION_PORT, NotificationPort } from "../../auth/domain/notification.port";
import { EVENT_REPOSITORY, EventRepository } from "../../campaigns/domain/event.repository";
import { USER_REPOSITORY, UserRepository } from "../../users/domain/user.repository";
import { EventReceivingWallet } from "../domain/event-receiving-wallet";
import { EVENT_RECEIVING_WALLET_REPOSITORY, EventReceivingWalletRepository } from "../domain/event-receiving-wallet.repository";

export interface ActivateReceivingWalletInput {
  campaignId: string;
  eventId: string;
  walletId: string;
  actorUserId: string;
  ip: string | null;
  userAgent: string | null;
}

@Injectable()
export class ActivateReceivingWalletUseCase {
  constructor(
    @Inject(EVENT_REPOSITORY) private readonly eventRepository: EventRepository,
    @Inject(EVENT_RECEIVING_WALLET_REPOSITORY) private readonly walletRepository: EventReceivingWalletRepository,
    private readonly recordAuditEvent: RecordAuditEventUseCase,
    @Inject(NOTIFICATION_PORT) private readonly notificationPort: NotificationPort,
    @Inject(USER_REPOSITORY) private readonly userRepository: UserRepository,
  ) {}

  async execute(input: ActivateReceivingWalletInput): Promise<EventReceivingWallet> {
    const event = await this.eventRepository.findById(input.eventId);
    if (!event || event.campaignId !== input.campaignId) throw new NotFoundException("evento no encontrado");
    const target = await this.walletRepository.findById(input.walletId);
    if (!target || target.eventId !== input.eventId) throw new NotFoundException("wallet no encontrada");

    if (target.isActive) return target;

    const previousAddress = event.receivingWalletAddress;
    const activated = await this.walletRepository.activateExisting(input.walletId, input.eventId);
    if (!activated) throw new NotFoundException("wallet no encontrada");

    await this.recordAuditEvent.execute({
      actorUserId: input.actorUserId, action: "EVENT_RECEIVING_WALLET_CHANGED", entityType: "Event", entityId: input.eventId,
      ip: input.ip, userAgent: input.userAgent,
      metadata: { previousAddress, newAddress: activated.address, reactivatedWalletId: activated.id },
    });

    const actor = await this.userRepository.findById(input.actorUserId);
    if (actor) {
      try {
        await this.notificationPort.sendSecurityAlert({
          type: "RECEIVING_WALLET_CHANGED", userEmail: actor.email, occurredAt: new Date(),
          eventId: input.eventId, eventName: event.name, previousAddress, newAddress: activated.address,
        });
      } catch {
        // fire-and-forget, mismo patrón que AddReceivingWalletUseCase.
      }
    }

    return activated;
  }
}
