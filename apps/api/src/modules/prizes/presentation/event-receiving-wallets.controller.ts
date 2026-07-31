import { Body, Controller, Headers, Ip, Param, Patch, Post, UseGuards } from "@nestjs/common";
import { IsNotEmpty, IsOptional, IsString, MaxLength } from "class-validator";
import { Role } from "@verixc/shared";
import { CurrentUser, AuthenticatedUser } from "../../auth/presentation/current-user.decorator";
import { JwtAuthGuard } from "../../auth/presentation/jwt-auth.guard";
import { Roles } from "../../auth/presentation/roles.decorator";
import { RolesGuard } from "../../auth/presentation/roles.guard";
import { StepUpGuard } from "../../auth/presentation/step-up.guard";
import { AddReceivingWalletUseCase } from "../application/add-receiving-wallet.use-case";
import { ActivateReceivingWalletUseCase } from "../application/activate-receiving-wallet.use-case";

class AddReceivingWalletDto {
  @IsString() @IsNotEmpty() stepUpToken!: string;
  @IsString() @IsNotEmpty() address!: string;
  @IsOptional() @IsString() @MaxLength(200) label?: string;
}

@Controller("campaigns/:campaignId/events/:eventId/receiving-wallets")
export class EventReceivingWalletsController {
  constructor(
    private readonly addReceivingWallet: AddReceivingWalletUseCase,
    private readonly activateReceivingWallet: ActivateReceivingWalletUseCase,
  ) {}

  @Post()
  @UseGuards(JwtAuthGuard, RolesGuard, StepUpGuard)
  @Roles(Role.SUPER_ADMIN)
  add(
    @Param("campaignId") campaignId: string,
    @Param("eventId") eventId: string,
    @Body() dto: AddReceivingWalletDto,
    @CurrentUser() actor: AuthenticatedUser,
    @Ip() ip: string,
    @Headers("user-agent") userAgent: string,
  ) {
    return this.addReceivingWallet.execute({
      campaignId, eventId, address: dto.address, label: dto.label ?? null,
      actorUserId: actor.id, ip, userAgent,
    });
  }

  @Patch(":walletId/activate")
  @UseGuards(JwtAuthGuard, RolesGuard, StepUpGuard)
  @Roles(Role.SUPER_ADMIN)
  activate(
    @Param("campaignId") campaignId: string,
    @Param("eventId") eventId: string,
    @Param("walletId") walletId: string,
    @Body() dto: { stepUpToken: string },
    @CurrentUser() actor: AuthenticatedUser,
    @Ip() ip: string,
    @Headers("user-agent") userAgent: string,
  ) {
    return this.activateReceivingWallet.execute({ campaignId, eventId, walletId, actorUserId: actor.id, ip, userAgent });
  }
}
