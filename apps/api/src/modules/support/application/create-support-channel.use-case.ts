import { Inject, Injectable } from "@nestjs/common";
import { RecordAuditEventUseCase } from "../../audit/application/record-audit-event.use-case";
import { SupportChannel, SupportChannelType } from "../domain/support-channel";
import { SUPPORT_CHANNEL_REPOSITORY, SupportChannelRepository } from "../domain/support-channel.repository";

export interface CreateSupportChannelInput {
  type: SupportChannelType;
  handle: string;
  actorUserId: string;
}

@Injectable()
export class CreateSupportChannelUseCase {
  constructor(
    @Inject(SUPPORT_CHANNEL_REPOSITORY) private readonly repository: SupportChannelRepository,
    private readonly recordAuditEvent: RecordAuditEventUseCase,
  ) {}

  async execute(input: CreateSupportChannelInput): Promise<SupportChannel> {
    const created = await this.repository.create({ type: input.type, handle: input.handle });
    await this.recordAuditEvent.execute({
      actorUserId: input.actorUserId, action: "SUPPORT_CHANNEL_CREATED", entityType: "SupportChannel", entityId: created.id,
      metadata: { type: created.type, handle: created.handle },
    });
    return created;
  }
}
