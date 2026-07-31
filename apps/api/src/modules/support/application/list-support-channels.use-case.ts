import { Inject, Injectable } from "@nestjs/common";
import { SupportChannel } from "../domain/support-channel";
import { SUPPORT_CHANNEL_REPOSITORY, SupportChannelRepository } from "../domain/support-channel.repository";

@Injectable()
export class ListSupportChannelsUseCase {
  constructor(@Inject(SUPPORT_CHANNEL_REPOSITORY) private readonly repository: SupportChannelRepository) {}
  execute(): Promise<SupportChannel[]> {
    return this.repository.list();
  }
}
