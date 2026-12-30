import { Inject, Injectable, UnauthorizedException } from "@nestjs/common";
import { PasswordHasher } from "../../../shared/security/password-hasher";
import { RecordAuditEventUseCase } from "../../audit/application/record-audit-event.use-case";
import { USER_REPOSITORY, UserRepository } from "../../users/domain/user.repository";
import { PendingAuthTokenService } from "../infrastructure/pending-auth-token.service";

export interface LoginInput {
  email: string;
  password: string;
}

export type LoginStatus = "CHANGE_PASSWORD_REQUIRED" | "TOTP_ENROLLMENT_REQUIRED" | "TOTP_VERIFICATION_REQUIRED";

export interface LoginResult {
  status: LoginStatus;
  pendingAuthToken: string;
}

@Injectable()
export class LoginUseCase {
  constructor(
    @Inject(USER_REPOSITORY) private readonly userRepository: UserRepository,
    private readonly passwordHasher: PasswordHasher,
    private readonly pendingAuthTokenService: PendingAuthTokenService,
    private readonly recordAuditEvent: RecordAuditEventUseCase,
  ) {}

  async execute(input: LoginInput, ip?: string, userAgent?: string): Promise<LoginResult> {
    const user = await this.userRepository.findByEmail(input.email);
    if (!user || !user.isActive) {
      await this.recordAuditEvent.execute({
        actorUserId: null,
        action: "LOGIN_FAILURE",
        entityType: "User",
        entityId: null,
        ip,
        userAgent,
        metadata: { reason: "USER_NOT_FOUND_OR_INACTIVE", email: input.email.slice(0, 254) },
      });
      throw new UnauthorizedException("credenciales inválidas");
    }

    const passwordValid = await this.passwordHasher.verify(user.passwordHash, input.password);
    if (!passwordValid) {
      await this.recordAuditEvent.execute({
        actorUserId: user.id,
        action: "LOGIN_FAILURE",
        entityType: "User",
        entityId: user.id,
        ip,
        userAgent,
      });
      throw new UnauthorizedException("credenciales inválidas");
    }

    await this.recordAuditEvent.execute({
      actorUserId: user.id,
      action: "LOGIN_PASSWORD_VALID",
      entityType: "User",
      entityId: user.id,
      ip,
      userAgent,
    });

    if (user.mustChangePassword) {
      return {
        status: "CHANGE_PASSWORD_REQUIRED",
        pendingAuthToken: this.pendingAuthTokenService.sign(user.id, "CHANGE_PASSWORD"),
      };
    }
    if (!user.totpEnabled) {
      return {
        status: "TOTP_ENROLLMENT_REQUIRED",
        pendingAuthToken: this.pendingAuthTokenService.sign(user.id, "ENROLL"),
      };
    }
    return {
      status: "TOTP_VERIFICATION_REQUIRED",
      pendingAuthToken: this.pendingAuthTokenService.sign(user.id, "VERIFY"),
    };
  }
}
