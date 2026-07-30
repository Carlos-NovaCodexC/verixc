import { Module } from "@nestjs/common";
import { AuditModule } from "../audit/audit.module";
import { CampaignsModule } from "../campaigns/campaigns.module";
import { OrdersModule } from "../orders/orders.module";
import { PaymentsModule } from "../payments/payments.module";
import { EVENT_DRAW_REPOSITORY } from "./domain/event-draw.repository";
import { PrismaEventDrawRepository } from "./infrastructure/prisma-event-draw.repository";
import { EventDrawScheduler } from "./infrastructure/event-draw.scheduler";
import { FinalizeEventDrawUseCase } from "./application/finalize-event-draw.use-case";
import { RunEventDrawUseCase } from "./application/run-event-draw.use-case";
import { RecordManualDrawResultUseCase } from "./application/record-manual-draw-result.use-case";

@Module({
  imports: [AuditModule, CampaignsModule, OrdersModule, PaymentsModule],
  providers: [
    { provide: EVENT_DRAW_REPOSITORY, useClass: PrismaEventDrawRepository },
    EventDrawScheduler,
    FinalizeEventDrawUseCase,
    RunEventDrawUseCase,
    RecordManualDrawResultUseCase,
  ],
})
export class LotteryModule {}
