import { Body, Controller, Delete, Get, Param, Patch, Post, UseGuards } from "@nestjs/common";
import { IsBoolean, IsIn, IsOptional, IsString, IsNotEmpty } from "class-validator";
import { Role } from "@verixc/shared";
import { CurrentUser, AuthenticatedUser } from "../../auth/presentation/current-user.decorator";
import { JwtAuthGuard } from "../../auth/presentation/jwt-auth.guard";
import { Roles } from "../../auth/presentation/roles.decorator";
import { RolesGuard } from "../../auth/presentation/roles.guard";
import { SupportChannelType } from "../domain/support-channel";
import { CreateSupportChannelUseCase } from "../application/create-support-channel.use-case";
import { UpdateSupportChannelUseCase } from "../application/update-support-channel.use-case";
import { DeleteSupportChannelUseCase } from "../application/delete-support-channel.use-case";
import { ListSupportChannelsUseCase } from "../application/list-support-channels.use-case";

class CreateSupportChannelDto {
  @IsIn(["WHATSAPP", "TELEGRAM"]) type!: SupportChannelType;
  @IsString() @IsNotEmpty() handle!: string;
}

class UpdateSupportChannelDto {
  @IsOptional() @IsString() @IsNotEmpty() handle?: string;
  @IsOptional() @IsBoolean() isActive?: boolean;
}

@Controller("support-channels")
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(Role.SUPER_ADMIN)
export class SupportChannelsController {
  constructor(
    private readonly createSupportChannel: CreateSupportChannelUseCase,
    private readonly updateSupportChannel: UpdateSupportChannelUseCase,
    private readonly deleteSupportChannel: DeleteSupportChannelUseCase,
    private readonly listSupportChannels: ListSupportChannelsUseCase,
  ) {}

  @Get()
  list() {
    return this.listSupportChannels.execute();
  }

  @Post()
  create(@Body() dto: CreateSupportChannelDto, @CurrentUser() actor: AuthenticatedUser) {
    return this.createSupportChannel.execute({ type: dto.type, handle: dto.handle, actorUserId: actor.id });
  }

  @Patch(":id")
  update(@Param("id") id: string, @Body() dto: UpdateSupportChannelDto, @CurrentUser() actor: AuthenticatedUser) {
    return this.updateSupportChannel.execute({ id, handle: dto.handle, isActive: dto.isActive, actorUserId: actor.id });
  }

  @Delete(":id")
  delete(@Param("id") id: string, @CurrentUser() actor: AuthenticatedUser) {
    return this.deleteSupportChannel.execute(id, actor.id);
  }
}
