import { Inject, Injectable, NotFoundException, UnauthorizedException } from "@nestjs/common";
import { validatePasswordStrength } from "../../../shared/security/validate-password-strength";
import { PasswordHasher } from "../../../shared/security/password-hasher";
import { RecordAuditEventUseCase } from "../../audit/application/record-audit-event.use-case";
import { USER_REPOSITORY, UserRepository } from "../../users/domain/user.repository";
import { PendingAuthTokenService } from "../infrastructure/pending-auth-token.service";
import { LoginResult } from "./login.use-case";

export interface ChangePasswordInput {
  pendingAuthToken: string;
  newPassword: string;
}

@Injectable()
export class ChangePasswordUseCase {
  constructor(
    @Inject(USER_REPOSITORY) private readonly userRepository: UserRepository,
    private readonly passwordHasher: PasswordHasher,
    private readonly pendingAuthTokenService: PendingAuthTokenService,
    private readonly recordAuditEvent: RecordAuditEventUseCase,
  ) {}

  async execute(input: ChangePasswordInput, ip?: string, userAgent?: string): Promise<LoginResult> {
    let userId: string;
    try {
      const payload = this.pendingAuthTokenService.verify(input.pendingAuthToken);
      if (payload.stage !== "CHANGE_PASSWORD") throw new Error("stage inválido");
      userId = payload.userId;
    } catch {
      throw new UnauthorizedException("pendingAuthToken inválido o expirado");
    }

    const user = await this.userRepository.findById(userId);
    if (!user) throw new NotFoundException("usuario no encontrado");

    validatePasswordStrength(input.newPassword);
    const passwordHash = await this.passwordHasher.hash(input.newPassword);
    await this.userRepository.update(userId, { passwordHash, mustChangePassword: false });

    await this.recordAuditEvent.execute({
      actorUserId: userId,
      action: "PASSWORD_CHANGED",
      entityType: "User",
      entityId: userId,
      ip,
      userAgent,
    });

    const updatedUser = await this.userRepository.findById(userId);
    if (!updatedUser) throw new NotFoundException("usuario no encontrado después de actualizar contraseña");

    const pendingAuthToken = this.pendingAuthTokenService.sign(userId, updatedUser.totpEnabled ? "VERIFY" : "ENROLL");
    return {
      status: updatedUser.totpEnabled ? "TOTP_VERIFICATION_REQUIRED" : "TOTP_ENROLLMENT_REQUIRED",
      pendingAuthToken,
    };
  }
}
