import { RecordAuditEventUseCase } from "../../audit/application/record-audit-event.use-case";
import { RefreshTokenRepository } from "../domain/refresh-token.repository";
import { LogoutUseCase } from "./logout.use-case";

describe("LogoutUseCase", () => {
  it("revoca el refresh token encontrado por su hash y audita", async () => {
    const refreshTokenRepository: jest.Mocked<RefreshTokenRepository> = {
      create: jest.fn(),
      findByTokenHash: jest.fn().mockResolvedValue({ id: "rt-1", userId: "user-1" }),
      revoke: jest.fn(),
      revokeAllForUser: jest.fn(),
    };
    const recordAuditEvent = { execute: jest.fn() } as unknown as RecordAuditEventUseCase;

    const useCase = new LogoutUseCase(refreshTokenRepository, recordAuditEvent);
    await useCase.execute("plain-token");

    expect(refreshTokenRepository.revoke).toHaveBeenCalledWith("rt-1");
    expect(recordAuditEvent.execute).toHaveBeenCalledWith(expect.objectContaining({ action: "LOGOUT" }));
  });

  it("no falla si el token ya no existe (logout idempotente)", async () => {
    const refreshTokenRepository: jest.Mocked<RefreshTokenRepository> = {
      create: jest.fn(),
      findByTokenHash: jest.fn().mockResolvedValue(null),
      revoke: jest.fn(),
      revokeAllForUser: jest.fn(),
    };
    const recordAuditEvent = { execute: jest.fn() } as unknown as RecordAuditEventUseCase;

    const useCase = new LogoutUseCase(refreshTokenRepository, recordAuditEvent);
    await expect(useCase.execute("desconocido")).resolves.toBeUndefined();
    expect(refreshTokenRepository.revoke).not.toHaveBeenCalled();
  });
});
