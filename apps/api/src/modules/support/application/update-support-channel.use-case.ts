import { Inject, Injectable, NotFoundException } from "@nestjs/common";
import { RecordAuditEventUseCase } from "../../audit/application/record-audit-event.use-case";
import { SupportChannel } from "../domain/support-channel";
import { SUPPORT_CHANNEL_REPOSITORY, SupportChannelRepository } from "../domain/support-channel.repository";

export interface UpdateSupportChannelInput {
  id: string;
  handle: string | undefined;
  isActive: boolean | undefined;
  actorUserId: string;
}

@Injectable()
export class UpdateSupportChannelUseCase {
  constructor(
    @Inject(SUPPORT_CHANNEL_REPOSITORY) private readonly repository: SupportChannelRepository,
    private readonly recordAuditEvent: RecordAuditEventUseCase,
  ) {}

  async execute(input: UpdateSupportChannelInput): Promise<SupportChannel> {
    const existing = await this.repository.findById(input.id);
    if (!existing) throw new NotFoundException("canal de soporte no encontrado");

    let updated = existing;
    if (input.handle !== undefined) updated = await this.repository.updateHandle(input.id, input.handle);
    if (input.isActive === true) updated = await this.repository.activate(input.id);
    if (input.isActive === false) updated = await this.repository.deactivate(input.id);

    await this.recordAuditEvent.execute({
      actorUserId: input.actorUserId, action: "SUPPORT_CHANNEL_UPDATED", entityType: "SupportChannel", entityId: input.id,
      metadata: { handle: input.handle, isActive: input.isActive },
    });

    return updated;
  }
}
