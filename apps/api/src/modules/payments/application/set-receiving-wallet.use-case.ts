import { BadRequestException, Inject, Injectable, NotFoundException } from "@nestjs/common";
import { ethers } from "ethers";
import { RecordAuditEventUseCase } from "../../audit/application/record-audit-event.use-case";
import { NOTIFICATION_PORT, NotificationPort } from "../../auth/domain/notification.port";
import { Event } from "../../campaigns/domain/event";
import { EVENT_REPOSITORY, EventRepository } from "../../campaigns/domain/event.repository";
import { USER_REPOSITORY, UserRepository } from "../../users/domain/user.repository";

export interface SetReceivingWalletInput {
  campaignId: string;
  eventId: string;
  receivingWalletAddress: string;
  actorUserId: string;
  ip: string | null;
  userAgent: string | null;
}

@Injectable()
export class SetReceivingWalletUseCase {
  constructor(
    @Inject(EVENT_REPOSITORY) private readonly eventRepository: EventRepository,
    @Inject(USER_REPOSITORY) private readonly userRepository: UserRepository,
    @Inject(NOTIFICATION_PORT) private readonly notificationPort: NotificationPort,
    private readonly recordAuditEvent: RecordAuditEventUseCase,
  ) {}

  async execute(input: SetReceivingWalletInput): Promise<Event> {
    const event = await this.eventRepository.findById(input.eventId);
    if (!event || event.campaignId !== input.campaignId) throw new NotFoundException("evento no encontrado");

    if (!ethers.isAddress(input.receivingWalletAddress)) {
      throw new BadRequestException("dirección de wallet inválida");
    }
    const checksummed = ethers.getAddress(input.receivingWalletAddress);
    const previousAddress = event.receivingWalletAddress;

    const updated = await this.eventRepository.updateReceivingWalletAddress(input.eventId, checksummed);

    await this.recordAuditEvent.execute({
      actorUserId: input.actorUserId,
      action: "EVENT_RECEIVING_WALLET_CHANGED",
      entityType: "Event",
      entityId: input.eventId,
      ip: input.ip,
      userAgent: input.userAgent,
      metadata: { previousAddress, newAddress: checksummed },
    });

    const actor = await this.userRepository.findById(input.actorUserId);
    if (actor) {
      try {
        await this.notificationPort.sendSecurityAlert({
          type: "RECEIVING_WALLET_CHANGED",
          userEmail: actor.email,
          occurredAt: new Date(),
          eventId: input.eventId,
          eventName: event.name,
          previousAddress,
          newAddress: checksummed,
        });
      } catch (error) {
        // Mismo criterio que REFRESH_TOKEN_REUSE_DETECTED (auth/application/refresh-token.use-case.ts):
        // un fallo al enviar la alerta (RESEND_API_KEY ausente/inválida, timeout de red) no debe
        // hacer parecer que el cambio de wallet falló — ya se guardó y quedó auditado, la
        // notificación es un efecto secundario cuyo éxito no debe condicionar la respuesta.
        console.error("Fallo al enviar alerta de seguridad RECEIVING_WALLET_CHANGED:", error);
      }
    }

    return updated;
  }
}
