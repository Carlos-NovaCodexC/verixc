import { Injectable, Module } from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";
import { ScheduleModule } from "@nestjs/schedule";
import { APP_GUARD } from "@nestjs/core";
import { ThrottlerGuard, ThrottlerModule } from "@nestjs/throttler";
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
import { AuditViewerModule } from "./modules/audit/audit-viewer.module";
import { PublicAuditModule } from "./modules/public-audit/public-audit.module";
import { PublicWinnersModule } from "./modules/public-winners/public-winners.module";
import { AnalyticsModule } from "./modules/analytics/analytics.module";
import { PostponementModule } from "./modules/postponement/postponement.module";

/** Subclase con nombre propio para poder sustituirla en tests (overrideProvider). */
@Injectable()
export class GlobalThrottlerGuard extends ThrottlerGuard {}

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    ScheduleModule.forRoot(),
    // Límite global por IP (catálogo público, consulta de orden, etc.). Los endpoints sensibles
    // (auth, órdenes, pagos) fijan uno más estricto con @Throttle(...).
    ThrottlerModule.forRoot([{ ttl: 60_000, limit: 120 }]),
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
    AuditViewerModule,
    PublicAuditModule,
    PublicWinnersModule,
    AnalyticsModule,
    PostponementModule,
  ],
  controllers: [HealthController],
  providers: [GlobalThrottlerGuard, { provide: APP_GUARD, useExisting: GlobalThrottlerGuard }],
})
export class AppModule {}
