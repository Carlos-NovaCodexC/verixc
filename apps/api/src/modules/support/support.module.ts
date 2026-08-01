import { Module } from "@nestjs/common";
import { AuditModule } from "../audit/audit.module";
import { AuthModule } from "../auth/auth.module";
import { SUPPORT_CHANNEL_REPOSITORY } from "./domain/support-channel.repository";
import { PrismaSupportChannelRepository } from "./infrastructure/prisma-support-channel.repository";
import { CreateSupportChannelUseCase } from "./application/create-support-channel.use-case";
import { UpdateSupportChannelUseCase } from "./application/update-support-channel.use-case";
import { DeleteSupportChannelUseCase } from "./application/delete-support-channel.use-case";
import { ListSupportChannelsUseCase } from "./application/list-support-channels.use-case";
import { ListActiveSupportChannelsUseCase } from "./application/list-active-support-channels.use-case";
import { SupportChannelsController } from "./presentation/support-channels.controller";
import { PublicSupportChannelController } from "./presentation/public-support-channel.controller";

@Module({
  imports: [AuditModule, AuthModule],
  controllers: [SupportChannelsController, PublicSupportChannelController],
  providers: [
    { provide: SUPPORT_CHANNEL_REPOSITORY, useClass: PrismaSupportChannelRepository },
    CreateSupportChannelUseCase,
    UpdateSupportChannelUseCase,
    DeleteSupportChannelUseCase,
    ListSupportChannelsUseCase,
    ListActiveSupportChannelsUseCase,
  ],
})
export class SupportModule {}
