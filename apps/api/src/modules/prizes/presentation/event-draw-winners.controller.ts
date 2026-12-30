import { Body, Controller, Get, Headers, Ip, Param, Post, UseGuards } from "@nestjs/common";
import { IsISO8601, IsNotEmpty, IsString, Matches } from "class-validator";
import { Role, TX_HASH_REGEX } from "@verixc/shared";
import { CurrentUser, AuthenticatedUser } from "../../auth/presentation/current-user.decorator";
import { JwtAuthGuard } from "../../auth/presentation/jwt-auth.guard";
import { Roles } from "../../auth/presentation/roles.decorator";
import { RolesGuard } from "../../auth/presentation/roles.guard";
import { StepUpGuard } from "../../auth/presentation/step-up.guard";
import { ListEventDrawWinnersUseCase } from "../application/list-event-draw-winners.use-case";
import { RegisterPrizeDeliveryUseCase } from "../application/register-prize-delivery.use-case";

class RegisterPrizeDeliveryDto {
  @IsString() @IsNotEmpty() stepUpToken!: string;
  @IsString() @IsNotEmpty() destinationWallet!: string;
  @IsString() @Matches(TX_HASH_REGEX, { message: "deliveryTxHash debe ser 0x seguido de 64 caracteres hexadecimales" }) deliveryTxHash!: string;
  @IsISO8601() deliveredAt!: string;
}

@Controller("campaigns/:campaignId/events/:eventId/draw/winners")
export class EventDrawWinnersController {
  constructor(
    private readonly listEventDrawWinners: ListEventDrawWinnersUseCase,
    private readonly registerPrizeDelivery: RegisterPrizeDeliveryUseCase,
  ) {}

  @Get()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.SUPER_ADMIN, Role.OPERATOR)
  list(@Param("campaignId") campaignId: string, @Param("eventId") eventId: string) {
    return this.listEventDrawWinners.execute(campaignId, eventId);
  }

  @Post(":eventDrawWinnerId/delivery")
  @UseGuards(JwtAuthGuard, RolesGuard, StepUpGuard)
  @Roles(Role.SUPER_ADMIN)
  registerDelivery(
    @Param("campaignId") campaignId: string,
    @Param("eventId") eventId: string,
    @Param("eventDrawWinnerId") eventDrawWinnerId: string,
    @Body() dto: RegisterPrizeDeliveryDto,
    @CurrentUser() actor: AuthenticatedUser,
    @Ip() ip: string,
    @Headers("user-agent") userAgent: string,
  ) {
    return this.registerPrizeDelivery.execute({
      campaignId, eventId, eventDrawWinnerId,
      destinationWallet: dto.destinationWallet, deliveryTxHash: dto.deliveryTxHash, deliveredAt: new Date(dto.deliveredAt),
      actorUserId: actor.id, ip, userAgent,
    });
  }
}
