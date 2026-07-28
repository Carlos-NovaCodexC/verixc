import { Inject, Injectable, NotFoundException, ForbiddenException } from "@nestjs/common";
import { Role } from "@verixc/shared";
import { generateTemporaryPassword } from "../../../shared/security/generate-temporary-password";
import { PasswordHasher } from "../../../shared/security/password-hasher";
import { REFRESH_TOKEN_REPOSITORY, RefreshTokenRepository } from "../../auth/domain/refresh-token.repository";
import { RecordAuditEventUseCase } from "../../audit/application/record-audit-event.use-case";
import { USER_REPOSITORY, UserRepository } from "../domain/user.repository";

@Injectable()
export class ResetOperatorPasswordUseCase {
  constructor(
    @Inject(USER_REPOSITORY) private readonly userRepository: UserRepository,
    @Inject(REFRESH_TOKEN_REPOSITORY) private readonly refreshTokenRepository: RefreshTokenRepository,
    private readonly passwordHasher: PasswordHasher,
    private readonly recordAuditEvent: RecordAuditEventUseCase,
  ) {}

  async execute(operatorId: string, actorUserId: string): Promise<{ temporaryPassword: string }> {
    const target = await this.userRepository.findById(operatorId);
    if (!target) throw new NotFoundException("usuario no encontrado");
    if (target.role !== Role.OPERATOR) throw new ForbiddenException("el usuario objetivo no es un Operador");

    const temporaryPassword = generateTemporaryPassword();
    const passwordHash = await this.passwordHasher.hash(temporaryPassword);

    await this.userRepository.update(operatorId, { passwordHash, mustChangePassword: true });
    await this.refreshTokenRepository.revokeAllForUser(operatorId);
    await this.recordAuditEvent.execute({
      actorUserId,
      action: "USER_PASSWORD_RESET",
      entityType: "User",
      entityId: operatorId,
    });

    return { temporaryPassword };
  }
}
