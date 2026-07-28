import { Inject, Injectable, NotFoundException, UnauthorizedException } from "@nestjs/common";
import { PasswordHasher } from "../../../shared/security/password-hasher";
import { SecretCipher } from "../../../shared/security/secret-cipher";
import { TotpService } from "../../../shared/security/totp.service";
import { RecordAuditEventUseCase } from "../../audit/application/record-audit-event.use-case";
import { USER_REPOSITORY, UserRepository } from "../../users/domain/user.repository";
import { BACKUP_CODE_REPOSITORY, BackupCodeRepository } from "../domain/backup-code.repository";
import { NOTIFICATION_PORT, NotificationPort } from "../domain/notification.port";
import { PendingAuthTokenService } from "../infrastructure/pending-auth-token.service";
import { IssueSessionUseCase } from "./issue-session.use-case";

export interface VerifyTotpInput {
  pendingAuthToken: string;
  code: string;
}

@Injectable()
export class VerifyTotpUseCase {
  constructor(
    @Inject(USER_REPOSITORY) private readonly userRepository: UserRepository,
    private readonly pendingAuthTokenService: PendingAuthTokenService,
    private readonly secretCipher: SecretCipher,
    private readonly totpService: TotpService,
    private readonly passwordHasher: PasswordHasher,
    @Inject(BACKUP_CODE_REPOSITORY) private readonly backupCodeRepository: BackupCodeRepository,
    @Inject(NOTIFICATION_PORT) private readonly notificationPort: NotificationPort,
    private readonly recordAuditEvent: RecordAuditEventUseCase,
    private readonly issueSession: IssueSessionUseCase,
  ) {}

  async execute(input: VerifyTotpInput, ip?: string, userAgent?: string): Promise<{ accessToken: string; refreshToken: string }> {
    let userId: string;
    try {
      const payload = this.pendingAuthTokenService.verify(input.pendingAuthToken);
      if (payload.stage !== "VERIFY") throw new Error("stage inválido");
      userId = payload.userId;
    } catch {
      throw new UnauthorizedException("pendingAuthToken inválido o expirado");
    }

    const user = await this.userRepository.findById(userId);
    if (!user || !user.totpSecret) throw new NotFoundException("usuario no encontrado o sin 2FA activo");

    const plainSecret = this.secretCipher.decrypt(user.totpSecret);
    if (this.totpService.verifyCode(plainSecret, input.code)) {
      return this.issueSession.execute(user, ip, userAgent);
    }

    const unusedCodes = await this.backupCodeRepository.findUnusedByUser(userId);
    for (const backupCode of unusedCodes) {
      if (await this.passwordHasher.verify(backupCode.codeHash, input.code)) {
        await this.backupCodeRepository.markUsed(backupCode.id);
        try {
          await this.notificationPort.sendSecurityAlert({
            type: "BACKUP_CODE_USED",
            userEmail: user.email,
            occurredAt: new Date(),
          });
        } catch (error) {
          // Un fallo al enviar la alerta de seguridad (p. ej. RESEND_API_KEY ausente/inválida
          // o timeout de red) no debe bloquear un login legítimo con código de respaldo válido
          // ni impedir el registro del evento de auditoría inmutable.
          console.error("Fallo al enviar alerta de seguridad BACKUP_CODE_USED:", error);
        }
        await this.recordAuditEvent.execute({
          actorUserId: userId,
          action: "BACKUP_CODE_USED",
          entityType: "User",
          entityId: userId,
          ip,
          userAgent,
        });
        return this.issueSession.execute(user, ip, userAgent);
      }
    }

    await this.recordAuditEvent.execute({
      actorUserId: userId,
      action: "LOGIN_2FA_FAILURE",
      entityType: "User",
      entityId: userId,
      ip,
      userAgent,
    });
    throw new UnauthorizedException("código 2FA inválido");
  }
}
