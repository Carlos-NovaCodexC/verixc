import { Body, Controller, Get, Headers, HttpCode, Ip, Param, Post, UseGuards } from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import { IsISO8601, IsString, MaxLength } from "class-validator";
import { Role } from "@verixc/shared";
import { CurrentUser, AuthenticatedUser } from "../../auth/presentation/current-user.decorator";
import { JwtAuthGuard } from "../../auth/presentation/jwt-auth.guard";
import { Public } from "../../auth/presentation/public.decorator";
import { Roles } from "../../auth/presentation/roles.decorator";
import { RolesGuard } from "../../auth/presentation/roles.guard";
import { ListPostponementsUseCase } from "../application/list-postponements.use-case";
import { PostponeEventUseCase } from "../application/postpone-event.use-case";
import { RequestPostponementRefundUseCase } from "../application/request-postponement-refund.use-case";

class PostponeDto {
  @IsISO8601() newDate!: string;
  @IsString() @MaxLength(1000) reason!: string;
}

@Controller()
export class PostponementController {
  constructor(
    private readonly postponeEvent: PostponeEventUseCase,
    private readonly listPostponements: ListPostponementsUseCase,
    private readonly requestRefund: RequestPostponementRefundUseCase,
  ) {}

  // Solo el Super Admin puede posponer un sorteo.
  @Post("campaigns/:campaignId/events/:eventId/postpone")
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.SUPER_ADMIN)
  postpone(@Param("campaignId") campaignId: string, @Param("eventId") eventId: string, @Body() dto: PostponeDto, @CurrentUser() actor: AuthenticatedUser) {
    return this.postponeEvent.execute(campaignId, eventId, { newDate: new Date(dto.newDate), reason: dto.reason }, actor.id);
  }

  @Get("events/:eventId/postponements")
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.SUPER_ADMIN, Role.OPERATOR)
  list(@Param("eventId") eventId: string) {
    return this.listPostponements.execute(eventId);
  }

  @Get("public/events/:eventId/postponements")
  @Public()
  listPublic(@Param("eventId") eventId: string) {
    return this.listPostponements.execute(eventId);
  }

  @Post("public/orders/:accessToken/request-refund")
  @Public()
  @HttpCode(200)
  @Throttle({ default: { limit: 10, ttl: 600_000 } })
  refund(@Param("accessToken") accessToken: string, @Ip() ip: string, @Headers("user-agent") userAgent: string) {
    return this.requestRefund.execute(accessToken, ip ?? null, userAgent ?? null);
  }
}
