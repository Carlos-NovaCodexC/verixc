import { Body, Controller, Delete, Get, Param, Patch, Post, UseGuards } from "@nestjs/common";
import { IsIn, IsISO8601, IsInt, IsNotEmpty, IsNumber, IsOptional, IsString, Matches, Min, MaxLength } from "class-validator";
import { Role } from "@verixc/shared";
import { CurrentUser, AuthenticatedUser } from "../../auth/presentation/current-user.decorator";
import { JwtAuthGuard } from "../../auth/presentation/jwt-auth.guard";
import { Roles } from "../../auth/presentation/roles.decorator";
import { RolesGuard } from "../../auth/presentation/roles.guard";
import { EventStatus, PrizeCurrency, SelectionMethod } from "../domain/event";
import { ChangeEventStatusUseCase } from "../application/change-event-status.use-case";
import { CreateEventUseCase } from "../application/create-event.use-case";
import { DeleteEventUseCase } from "../application/delete-event.use-case";
import { GetEventUseCase } from "../application/get-event.use-case";
import { ListEventsByCampaignUseCase } from "../application/list-events-by-campaign.use-case";
import { UpdateEventUseCase } from "../application/update-event.use-case";

class EventBodyDto {
  @IsString() @IsNotEmpty() @MaxLength(200) name!: string;
  @IsString() @IsNotEmpty() prizeDescription!: string;
  @IsISO8601() eventDate!: string;
  @IsIn(["BLOCKCHAIN", "LOTTERY"]) selectionMethod!: SelectionMethod;
  @IsIn([2, 3, 4]) digitCount!: number;
  @IsInt() @Min(1) maxBuyersPerNumber!: number;
  @IsNumber() @Min(0.000001) numberPrice!: number;
  @IsInt() @Min(0) salesCutoffMinutes!: number;
  @IsOptional() @IsString() @MaxLength(200) lotteryName?: string;
  // Monto exacto del premio como texto decimal (hasta 6 decimales, mayor que 0).
  @Matches(/^(?!0+(\.0+)?$)\d{1,12}(\.\d{1,6})?$/, { message: "prizeAmount debe ser un decimal positivo (hasta 6 decimales)" })
  prizeAmount!: string;
  @IsIn(["USDT_BEP20", "USDC_BEP20"]) prizeCurrency!: PrizeCurrency;
}

class ChangeEventStatusDto {
  @IsIn(["BORRADOR", "ACTIVA", "FINALIZADA", "CANCELADA"]) status!: EventStatus;
}

@Controller("campaigns/:campaignId/events")
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(Role.SUPER_ADMIN)
export class EventsController {
  constructor(
    private readonly createEvent: CreateEventUseCase,
    private readonly updateEvent: UpdateEventUseCase,
    private readonly changeEventStatus: ChangeEventStatusUseCase,
    private readonly listEventsByCampaign: ListEventsByCampaignUseCase,
    private readonly getEvent: GetEventUseCase,
    private readonly deleteEvent: DeleteEventUseCase,
  ) {}

  @Get()
  list(@Param("campaignId") campaignId: string) {
    return this.listEventsByCampaign.execute(campaignId);
  }

  @Post()
  create(@Param("campaignId") campaignId: string, @Body() dto: EventBodyDto, @CurrentUser() actor: AuthenticatedUser) {
    return this.createEvent.execute(
      { campaignId, ...dto, eventDate: new Date(dto.eventDate), lotteryName: dto.lotteryName ?? null },
      actor.id,
    );
  }

  @Get(":eventId")
  get(@Param("campaignId") campaignId: string, @Param("eventId") eventId: string) {
    return this.getEvent.execute(campaignId, eventId);
  }

  @Patch(":eventId")
  update(
    @Param("campaignId") campaignId: string,
    @Param("eventId") eventId: string,
    @Body() dto: EventBodyDto,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.updateEvent.execute(
      campaignId, eventId,
      { ...dto, eventDate: new Date(dto.eventDate), lotteryName: dto.lotteryName ?? null },
      actor.id,
    );
  }

  @Patch(":eventId/status")
  changeStatus(
    @Param("campaignId") campaignId: string,
    @Param("eventId") eventId: string,
    @Body() dto: ChangeEventStatusDto,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.changeEventStatus.execute(campaignId, eventId, dto.status, actor.id);
  }

  @Delete(":eventId")
  delete(@Param("campaignId") campaignId: string, @Param("eventId") eventId: string, @CurrentUser() actor: AuthenticatedUser) {
    return this.deleteEvent.execute(campaignId, eventId, actor.id);
  }
}
