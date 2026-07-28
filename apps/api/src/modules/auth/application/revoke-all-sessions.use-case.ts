import { Inject, Injectable } from "@nestjs/common";
import { RecordAuditEventUseCase } from "../../audit/application/record-audit-event.use-case";
import { REFRESH_TOKEN_REPOSITORY, RefreshTokenRepository } from "../domain/refresh-token.repository";

@Injectable()
export class RevokeAllSessionsUseCase {
  constructor(
    @Inject(REFRESH_TOKEN_REPOSITORY) private readonly refreshTokenRepository: RefreshTokenRepository,
    private readonly recordAuditEvent: RecordAuditEventUseCase,
  ) {}

  async execute(userId: string): Promise<void> {
    await this.refreshTokenRepository.revokeAllForUser(userId);
    await this.recordAuditEvent.execute({
      actorUserId: userId,
      action: "ALL_SESSIONS_REVOKED",
      entityType: "User",
      entityId: userId,
    });
  }
}
