import { Module } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { JwtModule } from "@nestjs/jwt";
import { Resend } from "resend";
import { REFRESH_TOKEN_REPOSITORY } from "./domain/refresh-token.repository";
import { NOTIFICATION_PORT } from "./domain/notification.port";
import { PrismaRefreshTokenRepository } from "./infrastructure/prisma-refresh-token.repository";
import { ResendNotificationAdapter } from "./infrastructure/resend-notification.adapter";
import { AccessTokenService } from "./infrastructure/access-token.service";
import { PendingAuthTokenService } from "./infrastructure/pending-auth-token.service";
import { JwtAuthGuard } from "./presentation/jwt-auth.guard";
import { RolesGuard } from "./presentation/roles.guard";

@Module({
  imports: [
    JwtModule.registerAsync({
      useFactory: (config: ConfigService) => ({
        secret: config.getOrThrow<string>("JWT_ACCESS_SECRET"),
        signOptions: { expiresIn: config.get<string>("JWT_ACCESS_TTL") ?? "15m" },
      }),
      inject: [ConfigService],
    }),
  ],
  providers: [
    { provide: REFRESH_TOKEN_REPOSITORY, useClass: PrismaRefreshTokenRepository },
    {
      provide: "RESEND_CLIENT",
      useFactory: (config: ConfigService) => new Resend(config.get("RESEND_API_KEY") ?? ""),
      inject: [ConfigService],
    },
    {
      provide: "NOTIFICATION_FROM_EMAIL",
      useFactory: (config: ConfigService) => config.getOrThrow<string>("NOTIFICATION_FROM_EMAIL"),
      inject: [ConfigService],
    },
    {
      provide: "SUPER_ADMIN_ALERT_EMAIL",
      useFactory: (config: ConfigService) => config.getOrThrow<string>("SUPER_ADMIN_ALERT_EMAIL"),
      inject: [ConfigService],
    },
    { provide: NOTIFICATION_PORT, useClass: ResendNotificationAdapter },
    AccessTokenService,
    {
      provide: PendingAuthTokenService,
      useFactory: (config: ConfigService) => new PendingAuthTokenService(config),
      inject: [ConfigService],
    },
    JwtAuthGuard,
    RolesGuard,
  ],
  exports: [REFRESH_TOKEN_REPOSITORY, NOTIFICATION_PORT, AccessTokenService, PendingAuthTokenService, JwtAuthGuard, RolesGuard],
})
export class AuthModule {}
