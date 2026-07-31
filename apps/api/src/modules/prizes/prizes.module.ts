import { Module } from "@nestjs/common";
import { AuditModule } from "../audit/audit.module";
import { AuthModule } from "../auth/auth.module";
import { CampaignsModule } from "../campaigns/campaigns.module";
import { EVENT_RECEIVING_WALLET_REPOSITORY } from "./domain/event-receiving-wallet.repository";
import { PrismaEventReceivingWalletRepository } from "./infrastructure/prisma-event-receiving-wallet.repository";

@Module({
  imports: [AuditModule, AuthModule, CampaignsModule],
  providers: [
    { provide: EVENT_RECEIVING_WALLET_REPOSITORY, useClass: PrismaEventReceivingWalletRepository },
  ],
})
export class PrizesModule {}
