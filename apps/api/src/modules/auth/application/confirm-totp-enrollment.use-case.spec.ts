import { UnauthorizedException } from "@nestjs/common";
import { Role } from "@verixc/shared";
import { PasswordHasher } from "../../../shared/security/password-hasher";
import { SecretCipher } from "../../../shared/security/secret-cipher";
import { TotpService } from "../../../shared/security/totp.service";
import { User } from "../../users/domain/user";
import { UserRepository } from "../../users/domain/user.repository";
import { BackupCodeRepository } from "../domain/backup-code.repository";
import { PendingAuthTokenService } from "../infrastructure/pending-auth-token.service";
import { RecordAuditEventUseCase } from "../../audit/application/record-audit-event.use-case";
import { IssueSessionUseCase } from "./issue-session.use-case";
import { ConfirmTotpEnrollmentUseCase } from "./confirm-totp-enrollment.use-case";

const user: User = {
  id: "user-1",
  email: "admin@verixc.local",
  passwordHash: "hash",
  role: Role.SUPER_ADMIN,
  totpSecret: "ENCRYPTED",
  totpEnabled: false,
  mustChangePassword: false,
  isActive: true,
  lastLoginAt: null,
  createdAt: new Date(),
  updatedAt: new Date(),
};

const recordAuditEvent = { execute: jest.fn() } as unknown as RecordAuditEventUseCase;

describe("ConfirmTotpEnrollmentUseCase", () => {
  it("activa totpEnabled, genera 10 códigos de respaldo y emite sesión", async () => {
    const userRepository = {
      findById: jest.fn().mockResolvedValue(user),
      update: jest.fn().mockResolvedValue({ ...user, totpEnabled: true }),
    } as unknown as jest.Mocked<UserRepository>;
    const pendingAuthTokenService = { verify: jest.fn().mockReturnValue({ userId: "user-1", stage: "ENROLL" }) } as unknown as PendingAuthTokenService;
    const totpService = { verifyCode: jest.fn().mockReturnValue(true) } as unknown as TotpService;
    const secretCipher = { decrypt: jest.fn().mockReturnValue("PLAIN-SECRET") } as unknown as SecretCipher;
    const passwordHasher = { hash: jest.fn().mockResolvedValue("code-hash") } as unknown as PasswordHasher;
    const backupCodeRepository: jest.Mocked<BackupCodeRepository> = {
      createMany: jest.fn(),
      findUnusedByUser: jest.fn(),
      markUsed: jest.fn(),
    };
    const issueSession = { execute: jest.fn().mockResolvedValue({ accessToken: "at", refreshToken: "rt" }) } as unknown as IssueSessionUseCase;

    const useCase = new ConfirmTotpEnrollmentUseCase(
      userRepository,
      pendingAuthTokenService,
      totpService,
      secretCipher,
      passwordHasher,
      backupCodeRepository,
      issueSession,
      recordAuditEvent,
    );
    const result = await useCase.execute({ pendingAuthToken: "token", code: "123456" }, "1.2.3.4", "jest");

    expect(userRepository.update).toHaveBeenCalledWith("user-1", { totpEnabled: true });
    expect(recordAuditEvent.execute).toHaveBeenCalledWith(
      expect.objectContaining({ actorUserId: "user-1", action: "TOTP_ENABLED", ip: "1.2.3.4", userAgent: "jest" }),
    );
    expect(result.backupCodes).toHaveLength(10);
    expect(new Set(result.backupCodes).size).toBe(10);
    expect(backupCodeRepository.createMany).toHaveBeenCalledWith("user-1", expect.arrayContaining([expect.any(String)]));
    expect(result.accessToken).toBe("at");
    expect(result.accessToken).toBe("at");
    expect(issueSession.execute).toHaveBeenCalledWith(expect.anything(), "1.2.3.4", "jest");

  it("rechaza un código TOTP incorrecto", async () => {
    const userRepository = { findById: jest.fn().mockResolvedValue(user), update: jest.fn() } as unknown as jest.Mocked<UserRepository>;
    const pendingAuthTokenService = { verify: jest.fn().mockReturnValue({ userId: "user-1", stage: "ENROLL" }) } as unknown as PendingAuthTokenService;
    const totpService = { verifyCode: jest.fn().mockReturnValue(false) } as unknown as TotpService;
    const secretCipher = { decrypt: jest.fn().mockReturnValue("PLAIN-SECRET") } as unknown as SecretCipher;
    const passwordHasher = { hash: jest.fn() } as unknown as PasswordHasher;
    const backupCodeRepository = { createMany: jest.fn(), findUnusedByUser: jest.fn(), markUsed: jest.fn() } as unknown as BackupCodeRepository;
    const issueSession = { execute: jest.fn() } as unknown as IssueSessionUseCase;

    const useCase = new ConfirmTotpEnrollmentUseCase(
      userRepository,
      pendingAuthTokenService,
      totpService,
      secretCipher,
      passwordHasher,
      backupCodeRepository,
      issueSession,
      recordAuditEvent,
    );
    await expect(useCase.execute({ pendingAuthToken: "token", code: "000000" })).rejects.toThrow(
      "código TOTP inválido",
    );
  });

  it("rechaza un pendingAuthToken cuyo stage no es ENROLL", async () => {
    const userRepository = { findById: jest.fn(), update: jest.fn() } as unknown as jest.Mocked<UserRepository>;
    const pendingAuthTokenService = { verify: jest.fn().mockReturnValue({ userId: "user-1", stage: "VERIFY" }) } as unknown as PendingAuthTokenService;
    const totpService = { verifyCode: jest.fn() } as unknown as TotpService;
    const secretCipher = { decrypt: jest.fn() } as unknown as SecretCipher;
    const passwordHasher = { hash: jest.fn() } as unknown as PasswordHasher;
    const backupCodeRepository = { createMany: jest.fn(), findUnusedByUser: jest.fn(), markUsed: jest.fn() } as unknown as BackupCodeRepository;
    const issueSession = { execute: jest.fn() } as unknown as IssueSessionUseCase;

    const useCase = new ConfirmTotpEnrollmentUseCase(
      userRepository,
      pendingAuthTokenService,
      totpService,
      secretCipher,
      passwordHasher,
      backupCodeRepository,
      issueSession,
      recordAuditEvent,
    );

    await expect(useCase.execute({ pendingAuthToken: "token", code: "123456" })).rejects.toThrow(UnauthorizedException);
    expect(userRepository.findById).not.toHaveBeenCalled();
  });
});
