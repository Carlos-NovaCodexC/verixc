import { Body, Controller, Headers, Ip, Param, Patch, UseGuards } from "@nestjs/common";
import { IsNotEmpty, IsString } from "class-validator";
import { Role } from "@verixc/shared";
import { CurrentUser, AuthenticatedUser } from "../../auth/presentation/current-user.decorator";
import { JwtAuthGuard } from "../../auth/presentation/jwt-auth.guard";
import { Roles } from "../../auth/presentation/roles.decorator";
import { RolesGuard } from "../../auth/presentation/roles.guard";
import { StepUpGuard } from "../../auth/presentation/step-up.guard";
import { SetReceivingWalletUseCase } from "../application/set-receiving-wallet.use-case";

class SetReceivingWalletDto {
  @IsString() @IsNotEmpty() stepUpToken!: string;
  @IsString() @IsNotEmpty() receivingWalletAddress!: string;
}

@Controller("campaigns/:campaignId/events/:eventId")
@UseGuards(JwtAuthGuard, RolesGuard, StepUpGuard)
@Roles(Role.SUPER_ADMIN)
export class EventReceivingWalletController {
  constructor(private readonly setReceivingWallet: SetReceivingWalletUseCase) {}

  @Patch("receiving-wallet")
  update(
    @Param("campaignId") campaignId: string,
    @Param("eventId") eventId: string,
    @Body() dto: SetReceivingWalletDto,
    @CurrentUser() actor: AuthenticatedUser,
    @Ip() ip: string,
    @Headers("user-agent") userAgent: string,
  ) {
    return this.setReceivingWallet.execute({
      campaignId, eventId, receivingWalletAddress: dto.receivingWalletAddress, actorUserId: actor.id, ip, userAgent,
    });
  }
}
