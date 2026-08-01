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
export class ListActiveSupportChannelsUseCase {
  constructor(@Inject(SUPPORT_CHANNEL_REPOSITORY) private readonly repository: SupportChannelRepository) {}

  async execute(): Promise<ActiveSupportChannelView[]> {
    const active = await this.repository.listActive();
    return active.map((channel) => ({ type: channel.type, handle: channel.handle, link: buildSupportLink(channel.type, channel.handle) }));
  }
}
