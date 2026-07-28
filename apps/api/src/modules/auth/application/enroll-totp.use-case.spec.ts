import { UnauthorizedException } from "@nestjs/common";
import { Role } from "@verixc/shared";
import { SecretCipher } from "../../../shared/security/secret-cipher";
import { TotpService } from "../../../shared/security/totp.service";
import { User } from "../../users/domain/user";
import { UserRepository } from "../../users/domain/user.repository";
import { PendingAuthTokenService } from "../infrastructure/pending-auth-token.service";
import { EnrollTotpUseCase } from "./enroll-totp.use-case";

const user: User = {
  id: "user-1",
  email: "admin@verixc.local",
  passwordHash: "hash",
  role: Role.SUPER_ADMIN,
  totpSecret: null,
  totpEnabled: false,
  mustChangePassword: false,
  isActive: true,
  lastLoginAt: null,
  createdAt: new Date(),
  updatedAt: new Date(),
};

describe("EnrollTotpUseCase", () => {
  it("genera un secreto, lo cifra y persiste, y devuelve la URI otpauth", async () => {
    const userRepository = {
      findById: jest.fn().mockResolvedValue(user),
      update: jest.fn().mockResolvedValue(user),
    } as unknown as jest.Mocked<UserRepository>;
    const pendingAuthTokenService = { verify: jest.fn().mockReturnValue({ userId: "user-1", stage: "ENROLL" }) } as unknown as PendingAuthTokenService;
    const totpService = {
      generateSecret: jest.fn().mockReturnValue("PLAIN-SECRET"),
      buildOtpAuthUri: jest.fn().mockReturnValue("otpauth://totp/VERIXC:admin@verixc.local?secret=PLAIN-SECRET"),
      verifyCode: jest.fn(),
    } as unknown as TotpService;
    const secretCipher = { encrypt: jest.fn().mockReturnValue("ENCRYPTED"), decrypt: jest.fn() } as unknown as SecretCipher;

    const useCase = new EnrollTotpUseCase(userRepository, pendingAuthTokenService, totpService, secretCipher);
    const result = await useCase.execute({ pendingAuthToken: "token" });

    expect(result.secret).toBe("PLAIN-SECRET");
    expect(result.otpAuthUri).toContain("otpauth://totp/");
    expect(userRepository.update).toHaveBeenCalledWith("user-1", { totpSecret: "ENCRYPTED" });
  });

  it("rechaza un pendingAuthToken cuyo stage no es ENROLL", async () => {
    const userRepository = {
      findById: jest.fn(),
      update: jest.fn(),
    } as unknown as jest.Mocked<UserRepository>;
    // El ataque exacto que este stage cierra: reusar un token de VERIFY (ya emitido para
    // una cuenta con 2FA activo) contra el endpoint de enrolamiento.
    const pendingAuthTokenService = { verify: jest.fn().mockReturnValue({ userId: "user-1", stage: "VERIFY" }) } as unknown as PendingAuthTokenService;
    const totpService = {
      generateSecret: jest.fn(),
      buildOtpAuthUri: jest.fn(),
      verifyCode: jest.fn(),
    } as unknown as TotpService;
    const secretCipher = { encrypt: jest.fn(), decrypt: jest.fn() } as unknown as SecretCipher;

    const useCase = new EnrollTotpUseCase(userRepository, pendingAuthTokenService, totpService, secretCipher);

    await expect(useCase.execute({ pendingAuthToken: "token" })).rejects.toThrow(UnauthorizedException);
    expect(userRepository.findById).not.toHaveBeenCalled();
  });
});
