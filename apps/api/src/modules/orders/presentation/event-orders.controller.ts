import { Public } from "../../auth/presentation/public.decorator";
import { Body, Controller, Get, Headers, Ip, Param, Post, UseGuards } from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import { ArrayNotEmpty, IsArray, IsEmail, IsInt, IsNotEmpty, IsOptional, IsString, MaxLength } from "class-validator";
import { Role } from "@verixc/shared";
import { JwtAuthGuard } from "../../auth/presentation/jwt-auth.guard";
import { Roles } from "../../auth/presentation/roles.decorator";
import { RolesGuard } from "../../auth/presentation/roles.guard";
import { ReserveOrderUseCase } from "../application/reserve-order.use-case";
import { ListOrdersByEventUseCase } from "../application/list-orders-by-event.use-case";

class ReserveOrderDto {
  @IsArray() @ArrayNotEmpty() @IsInt({ each: true }) numbers!: number[];
  @IsString() @IsNotEmpty() @MaxLength(200) publicName!: string;
  @IsString() @IsNotEmpty() whatsapp!: string;
  @IsOptional() @IsString() telegram?: string;
  @IsOptional() @IsEmail() email?: string;
  @IsString() @IsNotEmpty() captchaToken!: string;
}

@Controller("events/:eventId/orders")
export class EventOrdersController {
  constructor(
    private readonly reserveOrder: ReserveOrderUseCase,
    private readonly listOrdersByEvent: ListOrdersByEventUseCase,
  ) {}

  @Post()
  @Public()
  @Throttle({ default: { limit: 3, ttl: 300_000 } })
  create(
    @Param("eventId") eventId: string,
    @Body() dto: ReserveOrderDto,
    @Ip() ip: string,
    @Headers("user-agent") userAgent: string,
  ) {
    return this.reserveOrder.execute({
      eventId,
      numbers: dto.numbers,
      publicName: dto.publicName,
      whatsapp: dto.whatsapp,
      telegram: dto.telegram ?? null,
      email: dto.email ?? null,
      captchaToken: dto.captchaToken,
      ip,
      userAgent,
    });
  }

  @Get()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.SUPER_ADMIN, Role.OPERATOR)
  list(@Param("eventId") eventId: string) {
    return this.listOrdersByEvent.execute(eventId);
  }
}
