import { Inject, Injectable } from "@nestjs/common";
import { SupportChannelType } from "../domain/support-channel";
import { SUPPORT_CHANNEL_REPOSITORY, SupportChannelRepository } from "../domain/support-channel.repository";
import { buildSupportLink } from "../domain/support-link";

export interface ActiveSupportChannelView {
  type: SupportChannelType;
  handle: string;
  link: string;
}

@Injectable()
export class GetActiveSupportChannelUseCase {
  constructor(@Inject(SUPPORT_CHANNEL_REPOSITORY) private readonly repository: SupportChannelRepository) {}

  async execute(): Promise<ActiveSupportChannelView | null> {
    const active = await this.repository.findActive();
    if (!active) return null;
    return { type: active.type, handle: active.handle, link: buildSupportLink(active.type, active.handle) };
  }
}
