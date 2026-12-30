import { Module } from "@nestjs/common";
import { AuditModule } from "../audit/audit.module";
import { AuthModule } from "../auth/auth.module";
import { StepUpGuard } from "../auth/presentation/step-up.guard";
import { CampaignsModule } from "../campaigns/campaigns.module";
import { PaymentsModule } from "../payments/payments.module";
import { UsersModule } from "../users/users.module";
import { EVENT_RECEIVING_WALLET_REPOSITORY } from "./domain/event-receiving-wallet.repository";
import { PRIZE_DELIVERY_REPOSITORY } from "./domain/prize-delivery.repository";
import { EVENT_DRAW_WINNER_LIST_REPOSITORY } from "./domain/event-draw-winner-list.repository";
import { PrismaEventReceivingWalletRepository } from "./infrastructure/prisma-event-receiving-wallet.repository";
import { PrismaPrizeDeliveryRepository } from "./infrastructure/prisma-prize-delivery.repository";
import { PrismaEventDrawWinnerListRepository } from "./infrastructure/prisma-event-draw-winner-list.repository";
import { AddReceivingWalletUseCase } from "./application/add-receiving-wallet.use-case";
import { ActivateReceivingWalletUseCase } from "./application/activate-receiving-wallet.use-case";
import { UpdateReceivingWalletLabelUseCase } from "./application/update-receiving-wallet-label.use-case";
import { ListReceivingWalletsUseCase } from "./application/list-receiving-wallets.use-case";
import { ListEventDrawWinnersUseCase } from "./application/list-event-draw-winners.use-case";
import { RegisterPrizeDeliveryUseCase } from "./application/register-prize-delivery.use-case";
import { EventReceivingWalletsController } from "./presentation/event-receiving-wallets.controller";
import { EventDrawWinnersController } from "./presentation/event-draw-winners.controller";

@Module({
  imports: [AuditModule, AuthModule, CampaignsModule, PaymentsModule, UsersModule],
  controllers: [EventReceivingWalletsController, EventDrawWinnersController],
  providers: [
    { provide: EVENT_RECEIVING_WALLET_REPOSITORY, useClass: PrismaEventReceivingWalletRepository },
    { provide: PRIZE_DELIVERY_REPOSITORY, useClass: PrismaPrizeDeliveryRepository },
    { provide: EVENT_DRAW_WINNER_LIST_REPOSITORY, useClass: PrismaEventDrawWinnerListRepository },
    // `StepUpGuard` requiere re-declararse como provider propio de este
    // módulo — NestJS no resuelve las dependencias de una clase guard por
    // import+export transitivo cuando se referencia por clase en
    // `@UseGuards()`. Mismo ajuste ya documentado en `LotteryModule` y
    // `PaymentsModule`; su dependencia (STEP_UP_TOKEN_REPOSITORY) sí se
    // resuelve normalmente a través del import directo de `AuthModule`.
    StepUpGuard,
    AddReceivingWalletUseCase,
    ActivateReceivingWalletUseCase,
    UpdateReceivingWalletLabelUseCase,
    ListReceivingWalletsUseCase,
    ListEventDrawWinnersUseCase,
    RegisterPrizeDeliveryUseCase,
  ],
})
export class PrizesModule {}
