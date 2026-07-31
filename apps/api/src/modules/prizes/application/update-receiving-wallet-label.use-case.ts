import { Inject, Injectable, NotFoundException } from "@nestjs/common";
import { RecordAuditEventUseCase } from "../../audit/application/record-audit-event.use-case";
import { EVENT_REPOSITORY, EventRepository } from "../../campaigns/domain/event.repository";
import { EventReceivingWallet } from "../domain/event-receiving-wallet";
import { EVENT_RECEIVING_WALLET_REPOSITORY, EventReceivingWalletRepository } from "../domain/event-receiving-wallet.repository";

export interface UpdateReceivingWalletLabelInput {
  campaignId: string;
  eventId: string;
  walletId: string;
  label: string | null;
  actorUserId: string;
}

@Injectable()
export class UpdateReceivingWalletLabelUseCase {
  constructor(
    @Inject(EVENT_REPOSITORY) private readonly eventRepository: EventRepository,
    @Inject(EVENT_RECEIVING_WALLET_REPOSITORY) private readonly walletRepository: EventReceivingWalletRepository,
    private readonly recordAuditEvent: RecordAuditEventUseCase,
  ) {}

  async execute(input: UpdateReceivingWalletLabelInput): Promise<EventReceivingWallet> {
    const event = await this.eventRepository.findById(input.eventId);
    if (!event || event.campaignId !== input.campaignId) throw new NotFoundException("evento no encontrado");
    const target = await this.walletRepository.findById(input.walletId);
    if (!target || target.eventId !== input.eventId) throw new NotFoundException("wallet no encontrada");

    const updated = await this.walletRepository.updateLabel(input.walletId, input.label);

    await this.recordAuditEvent.execute({
      actorUserId: input.actorUserId, action: "EVENT_RECEIVING_WALLET_LABEL_UPDATED", entityType: "Event", entityId: input.eventId,
      metadata: { walletId: input.walletId, previousLabel: target.label, newLabel: input.label },
    });

    return updated;
  }
}
