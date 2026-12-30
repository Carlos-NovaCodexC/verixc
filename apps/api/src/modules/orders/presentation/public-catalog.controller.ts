import { Public } from "../../auth/presentation/public.decorator";
import { Body, Controller, Get, Headers, HttpCode, Ip, Param, Post } from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import { IsString, MaxLength } from "class-validator";
import { LookupOrdersUseCase } from "../application/lookup-orders.use-case";
import { ListActiveCampaignsUseCase } from "../application/list-active-campaigns.use-case";
import { GetActiveCampaignUseCase } from "../application/get-active-campaign.use-case";
import { ListActiveEventsByCampaignUseCase } from "../application/list-active-events-by-campaign.use-case";
import { GetActiveEventUseCase } from "../application/get-active-event.use-case";
import { GetAvailableNumbersUseCase } from "../application/get-available-numbers.use-case";

class LookupOrdersDto {
  @IsString() @MaxLength(30) whatsapp!: string;
  @IsString() @MaxLength(6) hashTail!: string;
  @IsString() @MaxLength(4096) captchaToken!: string;
}

@Controller("public")
@Public()
export class PublicCatalogController {
  constructor(
    private readonly listActiveCampaigns: ListActiveCampaignsUseCase,
    private readonly getActiveCampaign: GetActiveCampaignUseCase,
    private readonly listActiveEventsByCampaign: ListActiveEventsByCampaignUseCase,
    private readonly getActiveEvent: GetActiveEventUseCase,
    private readonly getAvailableNumbers: GetAvailableNumbersUseCase,
    private readonly lookupOrders: LookupOrdersUseCase,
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

  // "Consultar mis números": WhatsApp + final del hash de pago. Límite estricto (5 cada 10 min por IP) + CAPTCHA.
  @Post("orders/lookup")
  @HttpCode(200)
  @Throttle({ default: { limit: 5, ttl: 600_000 } })
  lookup(@Body() dto: LookupOrdersDto, @Ip() ip: string, @Headers("user-agent") userAgent: string) {
    return this.lookupOrders.execute({ ...dto, ip, userAgent });
  }
}
