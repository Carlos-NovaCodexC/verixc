import { Module } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { Resend } from "resend";
import { REFRESH_TOKEN_REPOSITORY } from "./domain/refresh-token.repository";
import { NOTIFICATION_PORT } from "./domain/notification.port";
import { PrismaRefreshTokenRepository } from "./infrastructure/prisma-refresh-token.repository";
import { ResendNotificationAdapter } from "./infrastructure/resend-notification.adapter";

// Mock Resend client for development/testing when API key is not available
class MockResendClient {
  emails = {
    send: async () => ({ data: { id: "mock-email-id" }, error: null }),
  };
}

@Module({
  providers: [
    { provide: REFRESH_TOKEN_REPOSITORY, useClass: PrismaRefreshTokenRepository },
    {
      provide: "RESEND_CLIENT",
      useFactory: (config: ConfigService) => {
        const apiKey = config.get("RESEND_API_KEY");
        if (!apiKey) {
          return new MockResendClient() as unknown as Resend;
        }
        return new Resend(apiKey);
      },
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
  ],
  exports: [REFRESH_TOKEN_REPOSITORY, NOTIFICATION_PORT],
})
export class AuthModule {}
