import { RecordAuditEventUseCase } from "../../audit/application/record-audit-event.use-case";
import { RefreshTokenRepository } from "../domain/refresh-token.repository";
import { RevokeAllSessionsUseCase } from "./revoke-all-sessions.use-case";

describe("RevokeAllSessionsUseCase", () => {
  it("revoca todas las sesiones del usuario y audita", async () => {
    const refreshTokenRepository: jest.Mocked<RefreshTokenRepository> = {
      create: jest.fn(),
      findByTokenHash: jest.fn(),
      revoke: jest.fn(),
      revokeAllForUser: jest.fn(),
    };
    const recordAuditEvent = { execute: jest.fn() } as unknown as RecordAuditEventUseCase;

    const useCase = new RevokeAllSessionsUseCase(refreshTokenRepository, recordAuditEvent);
    await useCase.execute("user-1");

    expect(refreshTokenRepository.revokeAllForUser).toHaveBeenCalledWith("user-1");
    expect(recordAuditEvent.execute).toHaveBeenCalledWith(
      expect.objectContaining({ action: "ALL_SESSIONS_REVOKED", entityId: "user-1" }),
    );
  });
});
