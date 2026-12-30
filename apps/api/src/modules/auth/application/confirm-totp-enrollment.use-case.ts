import { RecordAuditEventUseCase } from "../../audit/application/record-audit-event.use-case";
import { Inject, Injectable, NotFoundException, UnauthorizedException } from "@nestjs/common";
import { PasswordHasher } from "../../../shared/security/password-hasher";
import { SecretCipher } from "../../../shared/security/secret-cipher";
import { TotpService } from "../../../shared/security/totp.service";
import { generateTemporaryPassword } from "../../../shared/security/generate-temporary-password";
import { USER_REPOSITORY, UserRepository } from "../../users/domain/user.repository";
import { BACKUP_CODE_REPOSITORY, BackupCodeRepository } from "../domain/backup-code.repository";
import { PendingAuthTokenService } from "../infrastructure/pending-auth-token.service";
import { IssueSessionUseCase } from "./issue-session.use-case";

export interface ConfirmTotpEnrollmentInput {
  pendingAuthToken: string;
  code: string;
}

const BACKUP_CODE_COUNT = 10;

@Injectable()
export class ConfirmTotpEnrollmentUseCase {
  constructor(
    @Inject(USER_REPOSITORY) private readonly userRepository: UserRepository,
    private readonly pendingAuthTokenService: PendingAuthTokenService,
    private readonly totpService: TotpService,
    private readonly secretCipher: SecretCipher,
    private readonly passwordHasher: PasswordHasher,
    @Inject(BACKUP_CODE_REPOSITORY) private readonly backupCodeRepository: BackupCodeRepository,
    private readonly issueSession: IssueSessionUseCase,
    private readonly recordAuditEvent: RecordAuditEventUseCase,
  ) {}

  async execute(input: ConfirmTotpEnrollmentInput, ip?: string, userAgent?: string): Promise<{ accessToken: string; refreshToken: string; backupCodes: string[] }> {
    let userId: string;
    try {
      const payload = this.pendingAuthTokenService.verify(input.pendingAuthToken);
      if (payload.stage !== "ENROLL") throw new Error("stage inválido");
      userId = payload.userId;
    } catch {
      throw new UnauthorizedException("pendingAuthToken inválido o expirado");
    }

    const user = await this.userRepository.findById(userId);
    if (!user || !user.totpSecret) throw new NotFoundException("usuario no encontrado o sin enrolamiento iniciado");

    const plainSecret = this.secretCipher.decrypt(user.totpSecret);
    if (!this.totpService.verifyCode(plainSecret, input.code)) {
      throw new UnauthorizedException("código TOTP inválido");
    }

    const updatedUser = await this.userRepository.update(userId, { totpEnabled: true });
    await this.recordAuditEvent.execute({
      actorUserId: userId, action: "TOTP_ENABLED", entityType: "User", entityId: userId, ip, userAgent,
    });

    const backupCodes = Array.from({ length: BACKUP_CODE_COUNT }, () => generateTemporaryPassword());
    const codeHashes = await Promise.all(backupCodes.map((code) => this.passwordHasher.hash(code)));
    await this.backupCodeRepository.createMany(userId, codeHashes);

    const session = await this.issueSession.execute(updatedUser, ip, userAgent);
    return { ...session, backupCodes };
  }
}
