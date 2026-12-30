import { UnauthorizedException } from "@nestjs/common";
import { Role } from "@verixc/shared";
import { SecretCipher } from "../../../shared/security/secret-cipher";
import { TotpService } from "../../../shared/security/totp.service";
import { User } from "../../users/domain/user";
import { UserRepository } from "../../users/domain/user.repository";
import { StepUpTokenRepository } from "../domain/step-up-token.repository";
import { RecordAuditEventUseCase } from "../../audit/application/record-audit-event.use-case";
import { StepUpAuthUseCase } from "./step-up-auth.use-case";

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

const recordAuditEvent = { execute: jest.fn() } as unknown as RecordAuditEventUseCase;

describe("StepUpAuthUseCase", () => {
  it("devuelve un stepUpToken si el código TOTP es correcto", async () => {
    const userRepository = { findById: jest.fn().mockResolvedValue(user) } as unknown as jest.Mocked<UserRepository>;
    const secretCipher = { decrypt: jest.fn().mockReturnValue("PLAIN-SECRET") } as unknown as SecretCipher;
    const totpService = { verifyCode: jest.fn().mockReturnValue(true) } as unknown as TotpService;
    const stepUpTokenRepository: jest.Mocked<StepUpTokenRepository> = {
      create: jest.fn().mockResolvedValue({ id: "sut-1" }),
      findByTokenHash: jest.fn(),
      markUsed: jest.fn(),
      markUsedIfUnused: jest.fn(),
    };

    const useCase = new StepUpAuthUseCase(userRepository, secretCipher, totpService, stepUpTokenRepository, recordAuditEvent);
    const result = await useCase.execute("123456", "user-1", "1.2.3.4", "jest");

    expect(result.stepUpToken).toEqual(expect.any(String));
    expect(stepUpTokenRepository.create).toHaveBeenCalledWith(
      expect.objectContaining({ userId: "user-1" }),
    );
    expect(recordAuditEvent.execute).toHaveBeenCalledWith(
      expect.objectContaining({ actorUserId: "user-1", action: "STEP_UP_SUCCESS", ip: "1.2.3.4", userAgent: "jest" }),
    );
  });

  it("rechaza un código TOTP incorrecto", async () => {
    const userRepository = { findById: jest.fn().mockResolvedValue(user) } as unknown as jest.Mocked<UserRepository>;
    const secretCipher = { decrypt: jest.fn().mockReturnValue("PLAIN-SECRET") } as unknown as SecretCipher;
    const totpService = { verifyCode: jest.fn().mockReturnValue(false) } as unknown as TotpService;
    const stepUpTokenRepository = { create: jest.fn(), findByTokenHash: jest.fn(), markUsed: jest.fn() } as unknown as StepUpTokenRepository;

    const useCase = new StepUpAuthUseCase(userRepository, secretCipher, totpService, stepUpTokenRepository, recordAuditEvent);
    await expect(useCase.execute("000000", "user-1", "1.2.3.4", "jest")).rejects.toThrow(UnauthorizedException);
    expect(recordAuditEvent.execute).toHaveBeenCalledWith(
      expect.objectContaining({ actorUserId: "user-1", action: "STEP_UP_FAILURE", ip: "1.2.3.4" }),
    );
  });
});
