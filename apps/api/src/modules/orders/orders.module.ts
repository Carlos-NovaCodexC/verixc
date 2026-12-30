import { forwardRef, Module } from "@nestjs/common";
import { AuditModule } from "../audit/audit.module";
import { AuthModule } from "../auth/auth.module";
import { CampaignsModule } from "../campaigns/campaigns.module";
import { ORDER_REPOSITORY } from "./domain/order.repository";
import { PrismaOrderRepository } from "./infrastructure/prisma-order.repository";
import { TurnstileVerificationService } from "./infrastructure/turnstile-verification.service";
import { ExpireOrdersScheduler } from "./infrastructure/expire-orders.scheduler";
import { ReserveOrderUseCase } from "./application/reserve-order.use-case";
import { CancelOrderUseCase } from "./application/cancel-order.use-case";
import { ExpireOrdersUseCase } from "./application/expire-orders.use-case";
import { ExportEventOrdersCsvUseCase } from "./application/export-event-orders-csv.use-case";
import { LookupOrdersUseCase } from "./application/lookup-orders.use-case";
import { GetOrderByTokenUseCase } from "./application/get-order-by-token.use-case";
import { ListOrdersByEventUseCase } from "./application/list-orders-by-event.use-case";
import { GetAvailableNumbersUseCase } from "./application/get-available-numbers.use-case";
import { ListActiveCampaignsUseCase } from "./application/list-active-campaigns.use-case";
import { GetActiveCampaignUseCase } from "./application/get-active-campaign.use-case";
import { ListActiveEventsByCampaignUseCase } from "./application/list-active-events-by-campaign.use-case";
import { GetActiveEventUseCase } from "./application/get-active-event.use-case";
import { EventOrdersController } from "./presentation/event-orders.controller";
import { OrdersController } from "./presentation/orders.controller";
import { PublicCatalogController } from "./presentation/public-catalog.controller";

@Module({
  imports: [AuditModule, AuthModule, forwardRef(() => CampaignsModule)],
  controllers: [EventOrdersController, OrdersController, PublicCatalogController],
  providers: [
    { provide: ORDER_REPOSITORY, useClass: PrismaOrderRepository },
    TurnstileVerificationService,
    ExpireOrdersScheduler,
    ReserveOrderUseCase,
    CancelOrderUseCase,
    ExpireOrdersUseCase,
    GetOrderByTokenUseCase,
    LookupOrdersUseCase,
    ExportEventOrdersCsvUseCase,
    ListOrdersByEventUseCase,
    GetAvailableNumbersUseCase,
    ListActiveCampaignsUseCase,
    GetActiveCampaignUseCase,
    ListActiveEventsByCampaignUseCase,
    GetActiveEventUseCase,
  ],
  exports: [ORDER_REPOSITORY],
})
export class OrdersModule {}
