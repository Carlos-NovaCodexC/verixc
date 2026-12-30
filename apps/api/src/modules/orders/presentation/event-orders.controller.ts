import { Public } from "../../auth/presentation/public.decorator";
import { Body, Controller, Get, Header, Headers, Ip, Param, Post, UseGuards } from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import { ArrayNotEmpty, IsArray, IsInt, IsNotEmpty, IsOptional, IsString, MaxLength } from "class-validator";
import { Role } from "@verixc/shared";
import { JwtAuthGuard } from "../../auth/presentation/jwt-auth.guard";
import { Roles } from "../../auth/presentation/roles.decorator";
import { RolesGuard } from "../../auth/presentation/roles.guard";
import { CurrentUser, AuthenticatedUser } from "../../auth/presentation/current-user.decorator";
import { ExportEventOrdersCsvUseCase } from "../application/export-event-orders-csv.use-case";
import { ReserveOrderUseCase } from "../application/reserve-order.use-case";
import { ListOrdersByEventUseCase } from "../application/list-orders-by-event.use-case";

class ReserveOrderDto {
  @IsArray() @ArrayNotEmpty() @IsInt({ each: true }) numbers!: number[];
  @IsString() @IsNotEmpty() @MaxLength(200) publicName!: string;
  @IsString() @IsNotEmpty() whatsapp!: string;
  @IsOptional() @IsString() telegram?: string;
  @IsString() @IsNotEmpty() captchaToken!: string;
}

@Controller("events/:eventId/orders")
export class EventOrdersController {
  constructor(
    private readonly reserveOrder: ReserveOrderUseCase,
    private readonly listOrdersByEvent: ListOrdersByEventUseCase,
    private readonly exportOrdersCsv: ExportEventOrdersCsvUseCase,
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

  // Exportación CSV (datos de contacto): solo personal; queda en auditoría. Debe ir antes de cualquier ruta con :id.
  @Get("export.csv")
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.SUPER_ADMIN, Role.OPERATOR)
  @Header("Content-Type", "text/csv; charset=utf-8")
  @Header("Content-Disposition", 'attachment; filename="ordenes.csv"')
  exportCsv(@Param("eventId") eventId: string, @CurrentUser() actor: AuthenticatedUser, @Ip() ip: string, @Headers("user-agent") userAgent: string) {
    return this.exportOrdersCsv.execute(eventId, actor.id, ip, userAgent);
  }
}
