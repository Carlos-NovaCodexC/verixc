import { randomBytes } from "crypto";
import { Inject, Injectable } from "@nestjs/common";
import { hashOpaqueToken } from "../../../shared/security/hash-opaque-token";
import { RecordAuditEventUseCase } from "../../audit/application/record-audit-event.use-case";
import { User } from "../../users/domain/user";
import { USER_REPOSITORY, UserRepository } from "../../users/domain/user.repository";
import { AccessTokenService } from "../infrastructure/access-token.service";
import { REFRESH_TOKEN_REPOSITORY, RefreshTokenRepository } from "../domain/refresh-token.repository";

const REFRESH_TOKEN_TTL_MS = 30 * 24 * 60 * 60 * 1000;

@Injectable()
export class IssueSessionUseCase {
  constructor(
    private readonly accessTokenService: AccessTokenService,
    @Inject(REFRESH_TOKEN_REPOSITORY) private readonly refreshTokenRepository: RefreshTokenRepository,
    @Inject(USER_REPOSITORY) private readonly userRepository: UserRepository,
    private readonly recordAuditEvent: RecordAuditEventUseCase,
  ) {}

  async execute(user: User, ip?: string, userAgent?: string): Promise<{ accessToken: string; refreshToken: string }> {
    const accessToken = this.accessTokenService.sign({ sub: user.id, role: user.role });

    const refreshToken = randomBytes(32).toString("base64url");
    await this.refreshTokenRepository.create({
      userId: user.id,
      tokenHash: hashOpaqueToken(refreshToken),
      expiresAt: new Date(Date.now() + REFRESH_TOKEN_TTL_MS),
      ip,
      userAgent,
    });

    await this.userRepository.update(user.id, { lastLoginAt: new Date() });
    await this.recordAuditEvent.execute({
      actorUserId: user.id,
      action: "LOGIN_SUCCESS",
      entityType: "User",
      entityId: user.id,
      ip,
      userAgent,
    });

    return { accessToken, refreshToken };
  }
}
