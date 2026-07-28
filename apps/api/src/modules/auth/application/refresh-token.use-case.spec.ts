import { UnauthorizedException } from "@nestjs/common";
import { Role } from "@verixc/shared";
import { RecordAuditEventUseCase } from "../../audit/application/record-audit-event.use-case";
import { User } from "../../users/domain/user";
import { UserRepository } from "../../users/domain/user.repository";
import { AccessTokenService } from "../infrastructure/access-token.service";
import { NotificationPort } from "../domain/notification.port";
import { RefreshTokenRepository } from "../domain/refresh-token.repository";
import { RefreshTokenUseCase } from "./refresh-token.use-case";

const user: User = {
  id: "user-1",
  email: "admin@verixc.local",
  passwordHash: "hash",
  role: Role.SUPER_ADMIN,
  totpSecret: "secret",
  totpEnabled: true,
  mustChangePassword: false,
  isActive: true,
  lastLoginAt: null,
  createdAt: new Date(),
  updatedAt: new Date(),
};

function buildDeps() {
  const refreshTokenRepository: jest.Mocked<RefreshTokenRepository> = {
    create: jest.fn().mockResolvedValue({ id: "rt-2" }),
    findByTokenHash: jest.fn(),
    revoke: jest.fn(),
    revokeAllForUser: jest.fn(),
  };
  const accessTokenService = { sign: jest.fn().mockReturnValue("new-access-token"), verify: jest.fn() } as unknown as AccessTokenService;
  const userRepository = { findById: jest.fn().mockResolvedValue(user) } as unknown as jest.Mocked<UserRepository>;
  const notificationPort = { sendSecurityAlert: jest.fn() } as unknown as NotificationPort;
  const recordAuditEvent = { execute: jest.fn() } as unknown as RecordAuditEventUseCase;
  return { refreshTokenRepository, accessTokenService, userRepository, notificationPort, recordAuditEvent };
}

describe("RefreshTokenUseCase", () => {
  it("rota el refresh token y emite un nuevo access token", async () => {
    const deps = buildDeps();
    (deps.refreshTokenRepository.findByTokenHash as jest.Mock).mockResolvedValue({
      id: "rt-1", userId: "user-1", tokenHash: "h", revokedAt: null, expiresAt: new Date(Date.now() + 60_000),
    });
    const useCase = new RefreshTokenUseCase(deps.refreshTokenRepository, deps.accessTokenService, deps.userRepository, deps.notificationPort, deps.recordAuditEvent);

    const result = await useCase.execute("plain-token", "127.0.0.1", "jest");

    expect(result.accessToken).toBe("new-access-token");
    expect(deps.refreshTokenRepository.revoke).toHaveBeenCalledWith("rt-1");
    expect(deps.refreshTokenRepository.create).toHaveBeenCalled();
  });

  it("rechaza y revoca todas las sesiones si detecta reuso de un token ya rotado", async () => {
    const deps = buildDeps();
    (deps.refreshTokenRepository.findByTokenHash as jest.Mock).mockResolvedValue({
      id: "rt-1", userId: "user-1", tokenHash: "h", revokedAt: new Date(), expiresAt: new Date(Date.now() + 60_000),
    });
    const useCase = new RefreshTokenUseCase(deps.refreshTokenRepository, deps.accessTokenService, deps.userRepository, deps.notificationPort, deps.recordAuditEvent);

    await expect(useCase.execute("plain-token")).rejects.toThrow(UnauthorizedException);
    expect(deps.refreshTokenRepository.revokeAllForUser).toHaveBeenCalledWith("user-1");
    expect(deps.notificationPort.sendSecurityAlert).toHaveBeenCalledWith(
      expect.objectContaining({ type: "REFRESH_TOKEN_REUSE_DETECTED" }),
    );
    expect(deps.recordAuditEvent.execute).toHaveBeenCalledWith(
      expect.objectContaining({ action: "REFRESH_TOKEN_REUSE_DETECTED" }),
    );
  });

  it("rechaza un token desconocido", async () => {
    const deps = buildDeps();
    (deps.refreshTokenRepository.findByTokenHash as jest.Mock).mockResolvedValue(null);
    const useCase = new RefreshTokenUseCase(deps.refreshTokenRepository, deps.accessTokenService, deps.userRepository, deps.notificationPort, deps.recordAuditEvent);
    await expect(useCase.execute("desconocido")).rejects.toThrow(UnauthorizedException);
  });

  it("rechaza un token expirado", async () => {
    const deps = buildDeps();
    (deps.refreshTokenRepository.findByTokenHash as jest.Mock).mockResolvedValue({
      id: "rt-1", userId: "user-1", tokenHash: "h", revokedAt: null, expiresAt: new Date(Date.now() - 1000),
    });
    const useCase = new RefreshTokenUseCase(deps.refreshTokenRepository, deps.accessTokenService, deps.userRepository, deps.notificationPort, deps.recordAuditEvent);
    await expect(useCase.execute("expirado")).rejects.toThrow(UnauthorizedException);
  });

  it("completa la detección de reuso (revoca todo, audita y rechaza) aunque falle el envío de la alerta de seguridad", async () => {
    const deps = buildDeps();
    (deps.notificationPort.sendSecurityAlert as jest.Mock).mockRejectedValue(new Error("RESEND_API_KEY inválida"));
    (deps.refreshTokenRepository.findByTokenHash as jest.Mock).mockResolvedValue({
      id: "rt-1", userId: "user-1", tokenHash: "h", revokedAt: new Date(), expiresAt: new Date(Date.now() + 60_000),
    });
    const useCase = new RefreshTokenUseCase(deps.refreshTokenRepository, deps.accessTokenService, deps.userRepository, deps.notificationPort, deps.recordAuditEvent);
    const consoleErrorSpy = jest.spyOn(console, "error").mockImplementation(() => undefined);

    await expect(useCase.execute("plain-token")).rejects.toThrow(UnauthorizedException);

    expect(deps.refreshTokenRepository.revokeAllForUser).toHaveBeenCalledWith("user-1");
    expect(deps.notificationPort.sendSecurityAlert).toHaveBeenCalledWith(
      expect.objectContaining({ type: "REFRESH_TOKEN_REUSE_DETECTED" }),
    );
    expect(deps.recordAuditEvent.execute).toHaveBeenCalledWith(
      expect.objectContaining({ action: "REFRESH_TOKEN_REUSE_DETECTED" }),
    );
    expect(consoleErrorSpy).toHaveBeenCalled();

    consoleErrorSpy.mockRestore();
  });
});
