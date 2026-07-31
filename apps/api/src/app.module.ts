import { Module } from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";
import { ScheduleModule } from "@nestjs/schedule";
import { ThrottlerModule } from "@nestjs/throttler";
import { HealthController } from "./health/health.controller";
import { PrismaModule } from "./core/prisma/prisma.module";
import { SecurityModule } from "./shared/security/security.module";
import { AuditModule } from "./modules/audit/audit.module";
import { AuthModule } from "./modules/auth/auth.module";
import { UsersModule } from "./modules/users/users.module";
import { CampaignsModule } from "./modules/campaigns/campaigns.module";
import { OrdersModule } from "./modules/orders/orders.module";
import { PaymentsModule } from "./modules/payments/payments.module";
import { LotteryModule } from "./modules/lottery/lottery.module";
import { PrizesModule } from "./modules/prizes/prizes.module";
import { SupportModule } from "./modules/support/support.module";
import { PublicAuditModule } from "./modules/public-audit/public-audit.module";
import { PublicWinnersModule } from "./modules/public-winners/public-winners.module";
import { AnalyticsModule } from "./modules/analytics/analytics.module";

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    ScheduleModule.forRoot(),
    ThrottlerModule.forRoot([{ ttl: 60_000, limit: 5 }]),
    PrismaModule,
    SecurityModule,
    AuditModule,
    AuthModule,
    UsersModule,
    CampaignsModule,
    OrdersModule,
    PaymentsModule,
    LotteryModule,
    PrizesModule,
    SupportModule,
    PublicAuditModule,
    PublicWinnersModule,
    AnalyticsModule,
  ],
  controllers: [HealthController],
})
export class AppModule {}
