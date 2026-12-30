import { RecordAuditEventUseCase } from "../../audit/application/record-audit-event.use-case";
import { randomBytes } from "crypto";
import { Inject, Injectable, NotFoundException, UnauthorizedException } from "@nestjs/common";
import { hashOpaqueToken } from "../../../shared/security/hash-opaque-token";
import { SecretCipher } from "../../../shared/security/secret-cipher";
import { TotpService } from "../../../shared/security/totp.service";
import { USER_REPOSITORY, UserRepository } from "../../users/domain/user.repository";
import { STEP_UP_TOKEN_REPOSITORY, StepUpTokenRepository } from "../domain/step-up-token.repository";

const STEP_UP_TOKEN_TTL_MS = 2 * 60 * 1000;

@Injectable()
export class StepUpAuthUseCase {
  constructor(
    @Inject(USER_REPOSITORY) private readonly userRepository: UserRepository,
    private readonly secretCipher: SecretCipher,
    private readonly totpService: TotpService,
    @Inject(STEP_UP_TOKEN_REPOSITORY) private readonly stepUpTokenRepository: StepUpTokenRepository,
    private readonly recordAuditEvent: RecordAuditEventUseCase,
  ) {}

  async execute(code: string, userId: string, ip?: string, userAgent?: string): Promise<{ stepUpToken: string }> {
    const user = await this.userRepository.findById(userId);
    if (!user || !user.totpSecret) throw new NotFoundException("usuario no encontrado o sin 2FA activo");

    const plainSecret = this.secretCipher.decrypt(user.totpSecret);
    if (!this.totpService.verifyCode(plainSecret, code)) {
      await this.recordAuditEvent.execute({
        actorUserId: userId, action: "STEP_UP_FAILURE", entityType: "User", entityId: userId, ip, userAgent,
      });
      throw new UnauthorizedException("código TOTP inválido");
    }

    const plainToken = randomBytes(32).toString("base64url");
    await this.stepUpTokenRepository.create({
      userId,
      tokenHash: hashOpaqueToken(plainToken),
      expiresAt: new Date(Date.now() + STEP_UP_TOKEN_TTL_MS),
    });

    await this.recordAuditEvent.execute({
      actorUserId: userId, action: "STEP_UP_SUCCESS", entityType: "User", entityId: userId, ip, userAgent,
    });
    return { stepUpToken: plainToken };
  }
}
