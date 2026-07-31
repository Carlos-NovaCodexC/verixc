import { Inject, Injectable, NotFoundException } from "@nestjs/common";
import { RecordAuditEventUseCase } from "../../audit/application/record-audit-event.use-case";
import { SUPPORT_CHANNEL_REPOSITORY, SupportChannelRepository } from "../domain/support-channel.repository";

@Injectable()
export class DeleteSupportChannelUseCase {
  constructor(
    @Inject(SUPPORT_CHANNEL_REPOSITORY) private readonly repository: SupportChannelRepository,
    private readonly recordAuditEvent: RecordAuditEventUseCase,
  ) {}

  async execute(id: string, actorUserId: string): Promise<void> {
    const existing = await this.repository.findById(id);
    if (!existing) throw new NotFoundException("canal de soporte no encontrado");
    await this.repository.delete(id);
    await this.recordAuditEvent.execute({
      actorUserId, action: "SUPPORT_CHANNEL_DELETED", entityType: "SupportChannel", entityId: id,
      metadata: { type: existing.type, handle: existing.handle },
    });
  }
}
