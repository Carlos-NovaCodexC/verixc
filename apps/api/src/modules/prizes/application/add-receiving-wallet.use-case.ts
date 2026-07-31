import { BadRequestException, Inject, Injectable, NotFoundException } from "@nestjs/common";
import { ethers } from "ethers";
import { RecordAuditEventUseCase } from "../../audit/application/record-audit-event.use-case";
import { NOTIFICATION_PORT, NotificationPort } from "../../auth/domain/notification.port";
import { EVENT_REPOSITORY, EventRepository } from "../../campaigns/domain/event.repository";
import { USER_REPOSITORY, UserRepository } from "../../users/domain/user.repository";
import { EventReceivingWallet } from "../domain/event-receiving-wallet";
import { EVENT_RECEIVING_WALLET_REPOSITORY, EventReceivingWalletRepository } from "../domain/event-receiving-wallet.repository";

export interface AddReceivingWalletInput {
  campaignId: string;
  eventId: string;
  address: string;
  label: string | null;
  actorUserId: string;
  ip: string | null;
  userAgent: string | null;
}

@Injectable()
export class AddReceivingWalletUseCase {
  constructor(
    @Inject(EVENT_REPOSITORY) private readonly eventRepository: EventRepository,
    @Inject(EVENT_RECEIVING_WALLET_REPOSITORY) private readonly walletRepository: EventReceivingWalletRepository,
    private readonly recordAuditEvent: RecordAuditEventUseCase,
    @Inject(NOTIFICATION_PORT) private readonly notificationPort: NotificationPort,
    @Inject(USER_REPOSITORY) private readonly userRepository: UserRepository,
  ) {}

  async execute(input: AddReceivingWalletInput): Promise<EventReceivingWallet> {
    const event = await this.eventRepository.findById(input.eventId);
    if (!event || event.campaignId !== input.campaignId) throw new NotFoundException("evento no encontrado");
    if (!ethers.isAddress(input.address)) throw new BadRequestException("dirección de wallet inválida");
    const checksummed = ethers.getAddress(input.address);
    const previousAddress = event.receivingWalletAddress;

    const created = await this.walletRepository.addAndActivate({
      eventId: input.eventId, address: checksummed, label: input.label, createdByUserId: input.actorUserId,
    });

    await this.recordAuditEvent.execute({
      actorUserId: input.actorUserId, action: "EVENT_RECEIVING_WALLET_CHANGED", entityType: "Event", entityId: input.eventId,
      ip: input.ip, userAgent: input.userAgent,
      metadata: { previousAddress, newAddress: checksummed, newWalletId: created.id },
    });

    const actor = await this.userRepository.findById(input.actorUserId);
    if (actor) {
      try {
        await this.notificationPort.sendSecurityAlert({
          type: "RECEIVING_WALLET_CHANGED", userEmail: actor.email, occurredAt: new Date(),
          eventId: input.eventId, eventName: event.name, previousAddress, newAddress: checksummed,
        });
      } catch {
        // No bloquea el caso de uso — mismo patrón ya establecido en
        // SetReceivingWalletUseCase (Módulo 4) para REFRESH_TOKEN_REUSE_DETECTED.
      }
    }

    return created;
  }
}
