import { UnauthorizedException } from "@nestjs/common";
import { Role } from "@verixc/shared";
import { PasswordHasher } from "../../../shared/security/password-hasher";
import { SecretCipher } from "../../../shared/security/secret-cipher";
import { TotpService } from "../../../shared/security/totp.service";
import { RecordAuditEventUseCase } from "../../audit/application/record-audit-event.use-case";
import { User } from "../../users/domain/user";
import { UserRepository } from "../../users/domain/user.repository";
import { BackupCodeRepository } from "../domain/backup-code.repository";
import { NotificationPort } from "../domain/notification.port";
import { PendingAuthTokenService } from "../infrastructure/pending-auth-token.service";
import { IssueSessionUseCase } from "./issue-session.use-case";
import { VerifyTotpUseCase } from "./verify-totp.use-case";

const user: User = {
  id: "user-1",
  email: "admin@verixc.local",
  passwordHash: "hash",
  role: Role.SUPER_ADMIN,
  totpSecret: "ENCRYPTED",
  totpEnabled: true,
  mustChangePassword: false,
  isActive: true,
  lastLoginAt: null,
  createdAt: new Date(),
  updatedAt: new Date(),
};

function buildDeps() {
  const userRepository = { findById: jest.fn().mockResolvedValue(user) } as unknown as jest.Mocked<UserRepository>;
  const pendingAuthTokenService = { verify: jest.fn().mockReturnValue({ userId: "user-1", stage: "VERIFY" }) } as unknown as PendingAuthTokenService;
  const secretCipher = { decrypt: jest.fn().mockReturnValue("PLAIN-SECRET") } as unknown as SecretCipher;
  const totpService = { verifyCode: jest.fn() } as unknown as TotpService;
  const passwordHasher = { verify: jest.fn() } as unknown as PasswordHasher;
  const backupCodeRepository: jest.Mocked<BackupCodeRepository> = {
    createMany: jest.fn(),
    findUnusedByUser: jest.fn().mockResolvedValue([]),
    markUsed: jest.fn(),
  };
  const notificationPort = { sendSecurityAlert: jest.fn() } as unknown as NotificationPort;
  const recordAuditEvent = { execute: jest.fn() } as unknown as RecordAuditEventUseCase;
  const issueSession = { execute: jest.fn().mockResolvedValue({ accessToken: "at", refreshToken: "rt" }) } as unknown as IssueSessionUseCase;
  return { userRepository, pendingAuthTokenService, secretCipher, totpService, passwordHasher, backupCodeRepository, notificationPort, recordAuditEvent, issueSession };
}

describe("VerifyTotpUseCase", () => {
  it("emite sesión con un código TOTP válido", async () => {
    const deps = buildDeps();
    (deps.totpService.verifyCode as jest.Mock).mockReturnValue(true);
    const useCase = new VerifyTotpUseCase(
      deps.userRepository, deps.pendingAuthTokenService, deps.secretCipher, deps.totpService,
      deps.passwordHasher, deps.backupCodeRepository, deps.notificationPort, deps.recordAuditEvent, deps.issueSession,
    );
    const result = await useCase.execute({ pendingAuthToken: "token", code: "123456" });
    expect(result.accessToken).toBe("at");
    expect(deps.notificationPort.sendSecurityAlert).not.toHaveBeenCalled();
  });

  it("emite sesión con un código de respaldo válido, lo marca usado y notifica", async () => {
    const deps = buildDeps();
    (deps.totpService.verifyCode as jest.Mock).mockReturnValue(false);
    (deps.backupCodeRepository.findUnusedByUser as jest.Mock).mockResolvedValue([{ id: "bc-1", userId: "user-1", codeHash: "hash", usedAt: null }]);
    (deps.passwordHasher.verify as jest.Mock).mockResolvedValue(true);

    const useCase = new VerifyTotpUseCase(
      deps.userRepository, deps.pendingAuthTokenService, deps.secretCipher, deps.totpService,
      deps.passwordHasher, deps.backupCodeRepository, deps.notificationPort, deps.recordAuditEvent, deps.issueSession,
    );
    const result = await useCase.execute({ pendingAuthToken: "token", code: "backup-code-1" });

    expect(result.accessToken).toBe("at");
    expect(deps.backupCodeRepository.markUsed).toHaveBeenCalledWith("bc-1");
    expect(deps.notificationPort.sendSecurityAlert).toHaveBeenCalledWith(
      expect.objectContaining({ type: "BACKUP_CODE_USED", userEmail: "admin@verixc.local" }),
    );
    expect(deps.recordAuditEvent.execute).toHaveBeenCalledWith(expect.objectContaining({ action: "BACKUP_CODE_USED" }));
  });

  it("registra auditoría y emite sesión aunque falle el envío de la alerta de seguridad", async () => {
    const deps = buildDeps();
    (deps.totpService.verifyCode as jest.Mock).mockReturnValue(false);
    (deps.backupCodeRepository.findUnusedByUser as jest.Mock).mockResolvedValue([{ id: "bc-1", userId: "user-1", codeHash: "hash", usedAt: null }]);
    (deps.passwordHasher.verify as jest.Mock).mockResolvedValue(true);
    (deps.notificationPort.sendSecurityAlert as jest.Mock).mockRejectedValue(new Error("RESEND_API_KEY inválida"));
    const consoleErrorSpy = jest.spyOn(console, "error").mockImplementation(() => undefined);

    const useCase = new VerifyTotpUseCase(
      deps.userRepository, deps.pendingAuthTokenService, deps.secretCipher, deps.totpService,
      deps.passwordHasher, deps.backupCodeRepository, deps.notificationPort, deps.recordAuditEvent, deps.issueSession,
    );
    const result = await useCase.execute({ pendingAuthToken: "token", code: "backup-code-1" });

    expect(result).toEqual({ accessToken: "at", refreshToken: "rt" });
    expect(deps.recordAuditEvent.execute).toHaveBeenCalledWith(expect.objectContaining({ action: "BACKUP_CODE_USED" }));
    expect(deps.issueSession.execute).toHaveBeenCalledWith(user, undefined, undefined);
    expect(consoleErrorSpy).toHaveBeenCalled();

    consoleErrorSpy.mockRestore();
  });

  it("rechaza si ni el TOTP ni ningún código de respaldo coinciden", async () => {
    const deps = buildDeps();
    (deps.totpService.verifyCode as jest.Mock).mockReturnValue(false);
    const useCase = new VerifyTotpUseCase(
      deps.userRepository, deps.pendingAuthTokenService, deps.secretCipher, deps.totpService,
      deps.passwordHasher, deps.backupCodeRepository, deps.notificationPort, deps.recordAuditEvent, deps.issueSession,
    );
    await expect(useCase.execute({ pendingAuthToken: "token", code: "000000" })).rejects.toThrow("código 2FA inválido");
    expect(deps.recordAuditEvent.execute).toHaveBeenCalledWith(expect.objectContaining({ action: "LOGIN_2FA_FAILURE" }));
  });

  it("rechaza un pendingAuthToken cuyo stage no es VERIFY", async () => {
    const deps = buildDeps();
    // Un token de ENROLL (aún no ha completado el enrolamiento) no debe servir para
    // verificar 2FA en una sesión ya establecida.
    (deps.pendingAuthTokenService.verify as jest.Mock).mockReturnValue({ userId: "user-1", stage: "ENROLL" });

    const useCase = new VerifyTotpUseCase(
      deps.userRepository, deps.pendingAuthTokenService, deps.secretCipher, deps.totpService,
      deps.passwordHasher, deps.backupCodeRepository, deps.notificationPort, deps.recordAuditEvent, deps.issueSession,
    );

    await expect(useCase.execute({ pendingAuthToken: "token", code: "123456" })).rejects.toThrow(UnauthorizedException);
    expect(deps.userRepository.findById).not.toHaveBeenCalled();
  });
});
