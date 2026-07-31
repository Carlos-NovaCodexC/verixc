import { Module } from "@nestjs/common";
import { AuditModule } from "../audit/audit.module";
import { AuthModule } from "../auth/auth.module";
import { StepUpGuard } from "../auth/presentation/step-up.guard";
import { CampaignsModule } from "../campaigns/campaigns.module";
import { UsersModule } from "../users/users.module";
import { EVENT_RECEIVING_WALLET_REPOSITORY } from "./domain/event-receiving-wallet.repository";
import { PrismaEventReceivingWalletRepository } from "./infrastructure/prisma-event-receiving-wallet.repository";
import { AddReceivingWalletUseCase } from "./application/add-receiving-wallet.use-case";
import { ActivateReceivingWalletUseCase } from "./application/activate-receiving-wallet.use-case";
import { UpdateReceivingWalletLabelUseCase } from "./application/update-receiving-wallet-label.use-case";
import { ListReceivingWalletsUseCase } from "./application/list-receiving-wallets.use-case";
import { EventReceivingWalletsController } from "./presentation/event-receiving-wallets.controller";

@Module({
  imports: [AuditModule, AuthModule, CampaignsModule, UsersModule],
  controllers: [EventReceivingWalletsController],
  providers: [
    { provide: EVENT_RECEIVING_WALLET_REPOSITORY, useClass: PrismaEventReceivingWalletRepository },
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
  ],
})
export class PrizesModule {}
