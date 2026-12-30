import { Public } from "../../auth/presentation/public.decorator";
import { Controller, Get } from "@nestjs/common";
import { ListActiveSupportChannelsUseCase } from "../application/list-active-support-channels.use-case";

@Controller("public/support-channel")
@Public()
export class PublicSupportChannelController {
  constructor(private readonly listActiveSupportChannels: ListActiveSupportChannelsUseCase) {}

  @Get()
  get() {
    return this.listActiveSupportChannels.execute();
  }
}
