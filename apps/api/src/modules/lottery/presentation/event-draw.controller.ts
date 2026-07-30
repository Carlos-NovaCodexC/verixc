import { Body, Controller, Get, Headers, Ip, Param, Patch, UseGuards } from "@nestjs/common";
import { IsNotEmpty, IsOptional, IsString, IsUrl, Matches, MaxLength } from "class-validator";
import { Role } from "@verixc/shared";
import { CurrentUser, AuthenticatedUser } from "../../auth/presentation/current-user.decorator";
import { JwtAuthGuard } from "../../auth/presentation/jwt-auth.guard";
import { Roles } from "../../auth/presentation/roles.decorator";
import { RolesGuard } from "../../auth/presentation/roles.guard";
import { StepUpGuard } from "../../auth/presentation/step-up.guard";
import { GetEventDrawUseCase } from "../application/get-event-draw.use-case";
import { RecordManualDrawResultUseCase } from "../application/record-manual-draw-result.use-case";

class RecordManualDrawResultDto {
  @IsString() @IsNotEmpty() stepUpToken!: string;
  @IsString() @Matches(/^\d+$/) winningNumber!: string;
  @IsString() @IsNotEmpty() @MaxLength(200) lotteryName!: string;
  @IsUrl() officialUrl!: string;
  @IsOptional() @IsString() screenshotUrl?: string;
}

@Controller("campaigns/:campaignId/events/:eventId/draw")
export class EventDrawController {
  constructor(
    private readonly recordManualDrawResult: RecordManualDrawResultUseCase,
    private readonly getEventDraw: GetEventDrawUseCase,
  ) {}

  @Patch("manual")
  @UseGuards(JwtAuthGuard, RolesGuard, StepUpGuard)
  @Roles(Role.SUPER_ADMIN)
  recordManual(
    @Param("campaignId") campaignId: string,
    @Param("eventId") eventId: string,
    @Body() dto: RecordManualDrawResultDto,
    @CurrentUser() actor: AuthenticatedUser,
    @Ip() ip: string,
    @Headers("user-agent") userAgent: string,
  ) {
    return this.recordManualDrawResult.execute({
      campaignId, eventId, winningNumber: dto.winningNumber,
      lotteryName: dto.lotteryName, officialUrl: dto.officialUrl, screenshotUrl: dto.screenshotUrl ?? null,
      actorUserId: actor.id, ip, userAgent,
    });
  }

  @Get()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.SUPER_ADMIN, Role.OPERATOR)
  getDraw(@Param("campaignId") campaignId: string, @Param("eventId") eventId: string) {
    return this.getEventDraw.execute(campaignId, eventId);
  }
}
