import { Inject, Injectable } from "@nestjs/common";
import { hashOpaqueToken } from "../../../shared/security/hash-opaque-token";
import { RecordAuditEventUseCase } from "../../audit/application/record-audit-event.use-case";
import { REFRESH_TOKEN_REPOSITORY, RefreshTokenRepository } from "../domain/refresh-token.repository";

@Injectable()
export class LogoutUseCase {
  constructor(
    @Inject(REFRESH_TOKEN_REPOSITORY) private readonly refreshTokenRepository: RefreshTokenRepository,
    private readonly recordAuditEvent: RecordAuditEventUseCase,
  ) {}

  async execute(plainToken: string): Promise<void> {
    const stored = await this.refreshTokenRepository.findByTokenHash(hashOpaqueToken(plainToken));
    if (!stored) return;

    await this.refreshTokenRepository.revoke(stored.id);
    await this.recordAuditEvent.execute({
      actorUserId: stored.userId,
      action: "LOGOUT",
      entityType: "User",
      entityId: stored.userId,
    });
  }
}
