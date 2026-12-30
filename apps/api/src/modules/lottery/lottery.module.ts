import { Module } from "@nestjs/common";
import { AuditModule } from "../audit/audit.module";
import { AuthModule } from "../auth/auth.module";
import { StepUpGuard } from "../auth/presentation/step-up.guard";
import { CampaignsModule } from "../campaigns/campaigns.module";
import { OrdersModule } from "../orders/orders.module";
import { PaymentsModule } from "../payments/payments.module";
import { EVENT_DRAW_REPOSITORY } from "./domain/event-draw.repository";
import { PrismaEventDrawRepository } from "./infrastructure/prisma-event-draw.repository";
import { PublicAuditModule } from "../public-audit/public-audit.module";
import { EVENT_FREEZE_REPOSITORY } from "./domain/event-freeze.repository";
import { PrismaEventFreezeRepository } from "./infrastructure/prisma-event-freeze.repository";
import { EventFreezeScheduler } from "./infrastructure/event-freeze.scheduler";
import { FreezeEventUseCase } from "./application/freeze-event.use-case";
import { RunEventDrawAbUseCase } from "./application/run-event-draw-ab.use-case";
import { EventDrawScheduler } from "./infrastructure/event-draw.scheduler";
import { FinalizeEventDrawUseCase } from "./application/finalize-event-draw.use-case";
import { RunEventDrawUseCase } from "./application/run-event-draw.use-case";
import { RecordManualDrawResultUseCase } from "./application/record-manual-draw-result.use-case";
import { GetEventDrawUseCase } from "./application/get-event-draw.use-case";
import { UploadEventDrawScreenshotUseCase } from "./application/upload-event-draw-screenshot.use-case";
import { EventDrawController } from "./presentation/event-draw.controller";

@Module({
  imports: [AuditModule, AuthModule, CampaignsModule, OrdersModule, PaymentsModule, PublicAuditModule],
  controllers: [EventDrawController],
  providers: [
    { provide: EVENT_DRAW_REPOSITORY, useClass: PrismaEventDrawRepository },
    // `StepUpGuard` requiere re-declararse como provider propio de este
    // módulo — NestJS no resuelve las dependencias de una clase guard por
    // import+export transitivo cuando se referencia por clase en
    // `@UseGuards()`. Mismo ajuste ya documentado en `PaymentsModule`
    // (Módulo 4); su dependencia (STEP_UP_TOKEN_REPOSITORY) sí se resuelve
    // normalmente a través del import directo de `AuthModule` arriba.
    { provide: EVENT_FREEZE_REPOSITORY, useClass: PrismaEventFreezeRepository },
    StepUpGuard,
    EventFreezeScheduler,
    FreezeEventUseCase,
    RunEventDrawAbUseCase,
    EventDrawScheduler,
    FinalizeEventDrawUseCase,
    RunEventDrawUseCase,
    RecordManualDrawResultUseCase,
    GetEventDrawUseCase,
    UploadEventDrawScreenshotUseCase,
  ],
})
export class LotteryModule {}
