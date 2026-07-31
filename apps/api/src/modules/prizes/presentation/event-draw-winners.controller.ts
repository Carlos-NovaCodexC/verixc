import { Controller, Get, Param, UseGuards } from "@nestjs/common";
import { Role } from "@verixc/shared";
import { JwtAuthGuard } from "../../auth/presentation/jwt-auth.guard";
import { Roles } from "../../auth/presentation/roles.decorator";
import { RolesGuard } from "../../auth/presentation/roles.guard";
import { ListEventDrawWinnersUseCase } from "../application/list-event-draw-winners.use-case";

@Controller("campaigns/:campaignId/events/:eventId/draw/winners")
export class EventDrawWinnersController {
  constructor(private readonly listEventDrawWinners: ListEventDrawWinnersUseCase) {}

  @Get()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.SUPER_ADMIN, Role.OPERATOR)
  list(@Param("campaignId") campaignId: string, @Param("eventId") eventId: string) {
    return this.listEventDrawWinners.execute(campaignId, eventId);
  }
}
