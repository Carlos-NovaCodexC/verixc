import { Module } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { JwtModule } from "@nestjs/jwt";
import { Resend } from "resend";
import { AuditModule } from "../audit/audit.module";
import { USER_REPOSITORY } from "../users/domain/user.repository";
import { PrismaUserRepository } from "../users/infrastructure/prisma-user.repository";
import { REFRESH_TOKEN_REPOSITORY } from "./domain/refresh-token.repository";
import { BACKUP_CODE_REPOSITORY } from "./domain/backup-code.repository";
import { NOTIFICATION_PORT } from "./domain/notification.port";
import { STEP_UP_TOKEN_REPOSITORY } from "./domain/step-up-token.repository";
import { PrismaRefreshTokenRepository } from "./infrastructure/prisma-refresh-token.repository";
import { PrismaBackupCodeRepository } from "./infrastructure/prisma-backup-code.repository";
import { PrismaStepUpTokenRepository } from "./infrastructure/prisma-step-up-token.repository";
import { ResendNotificationAdapter } from "./infrastructure/resend-notification.adapter";
import { AccessTokenService } from "./infrastructure/access-token.service";
import { PendingAuthTokenService } from "./infrastructure/pending-auth-token.service";
import { JwtAuthGuard } from "./presentation/jwt-auth.guard";
import { RolesGuard } from "./presentation/roles.guard";
import { StepUpGuard } from "./presentation/step-up.guard";
import { LoginUseCase } from "./application/login.use-case";
import { ChangePasswordUseCase } from "./application/change-password.use-case";
import { IssueSessionUseCase } from "./application/issue-session.use-case";
import { EnrollTotpUseCase } from "./application/enroll-totp.use-case";
import { ConfirmTotpEnrollmentUseCase } from "./application/confirm-totp-enrollment.use-case";
import { VerifyTotpUseCase } from "./application/verify-totp.use-case";
import { RefreshTokenUseCase } from "./application/refresh-token.use-case";
import { LogoutUseCase } from "./application/logout.use-case";
import { RevokeAllSessionsUseCase } from "./application/revoke-all-sessions.use-case";
import { StepUpAuthUseCase } from "./application/step-up-auth.use-case";
import { AuthController } from "./presentation/auth.controller";

@Module({
  imports: [
    AuditModule,
    JwtModule.registerAsync({
      useFactory: (config: ConfigService) => ({
        secret: config.getOrThrow<string>("JWT_ACCESS_SECRET"),
        signOptions: { expiresIn: config.get<string>("JWT_ACCESS_TTL") ?? "15m" },
      }),
      inject: [ConfigService],
    }),
  ],
  controllers: [AuthController],
  providers: [
    { provide: REFRESH_TOKEN_REPOSITORY, useClass: PrismaRefreshTokenRepository },
    { provide: BACKUP_CODE_REPOSITORY, useClass: PrismaBackupCodeRepository },
    { provide: STEP_UP_TOKEN_REPOSITORY, useClass: PrismaStepUpTokenRepository },
    { provide: USER_REPOSITORY, useClass: PrismaUserRepository },
    {
      provide: "RESEND_CLIENT",
      useFactory: (config: ConfigService): Resend | null => {
        const key = config.get<string>("RESEND_API_KEY");
        return key ? new Resend(key) : null;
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
    AccessTokenService,
    {
      provide: PendingAuthTokenService,
      useFactory: (config: ConfigService) => new PendingAuthTokenService(config),
      inject: [ConfigService],
    },
    JwtAuthGuard,
    RolesGuard,
    LoginUseCase,
    ChangePasswordUseCase,
    IssueSessionUseCase,
    EnrollTotpUseCase,
    ConfirmTotpEnrollmentUseCase,
    VerifyTotpUseCase,
    RefreshTokenUseCase,
    LogoutUseCase,
    RevokeAllSessionsUseCase,
    StepUpAuthUseCase,
    StepUpGuard,
  ],
  exports: [
    REFRESH_TOKEN_REPOSITORY,
    STEP_UP_TOKEN_REPOSITORY,
    NOTIFICATION_PORT,
    AccessTokenService,
    PendingAuthTokenService,
    JwtAuthGuard,
    RolesGuard,
    StepUpGuard,
  ],
})
export class AuthModule {}
