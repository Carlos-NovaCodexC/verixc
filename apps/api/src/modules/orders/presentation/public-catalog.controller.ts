import { Public } from "../../auth/presentation/public.decorator";
import { Controller, Get, Param } from "@nestjs/common";
import { ListActiveCampaignsUseCase } from "../application/list-active-campaigns.use-case";
import { GetActiveCampaignUseCase } from "../application/get-active-campaign.use-case";
import { ListActiveEventsByCampaignUseCase } from "../application/list-active-events-by-campaign.use-case";
import { GetActiveEventUseCase } from "../application/get-active-event.use-case";
import { GetAvailableNumbersUseCase } from "../application/get-available-numbers.use-case";

@Controller("public")
@Public()
export class PublicCatalogController {
  constructor(
    private readonly listActiveCampaigns: ListActiveCampaignsUseCase,
    private readonly getActiveCampaign: GetActiveCampaignUseCase,
    private readonly listActiveEventsByCampaign: ListActiveEventsByCampaignUseCase,
    private readonly getActiveEvent: GetActiveEventUseCase,
    private readonly getAvailableNumbers: GetAvailableNumbersUseCase,
  ) {}

  @Get("campaigns")
  listCampaigns() {
    return this.listActiveCampaigns.execute();
  }

  @Get("campaigns/:id")
  getCampaign(@Param("id") id: string) {
    return this.getActiveCampaign.execute(id);
  }

  @Get("campaigns/:id/events")
  listEvents(@Param("id") id: string) {
    return this.listActiveEventsByCampaign.execute(id);
  }

  @Get("events/:id")
  getEvent(@Param("id") id: string) {
    return this.getActiveEvent.execute(id);
  }

  @Get("events/:id/numbers")
  getNumbers(@Param("id") id: string) {
    return this.getAvailableNumbers.execute(id);
  }
}
