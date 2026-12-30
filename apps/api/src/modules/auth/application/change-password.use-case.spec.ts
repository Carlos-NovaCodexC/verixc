import { UnauthorizedException } from "@nestjs/common";
import { Role } from "@verixc/shared";
import { PasswordHasher } from "../../../shared/security/password-hasher";
import { RecordAuditEventUseCase } from "../../audit/application/record-audit-event.use-case";
import { User } from "../../users/domain/user";
import { UserRepository } from "../../users/domain/user.repository";
import { PendingAuthTokenService } from "../infrastructure/pending-auth-token.service";
import { ChangePasswordUseCase } from "./change-password.use-case";

function buildUser(overrides: Partial<User> = {}): User {
  return {
    id: "user-1",
    email: "operador@verixc.local",
    passwordHash: "old-hash",
    role: Role.OPERATOR,
    totpSecret: null,
    totpEnabled: false,
    mustChangePassword: true,
    isActive: true,
    lastLoginAt: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  };
}

describe("ChangePasswordUseCase", () => {
  it("actualiza la contraseña, limpia mustChangePassword y avanza al siguiente gate", async () => {
    const user = buildUser();
    const userRepository = {
      create: jest.fn(),
      findByEmail: jest.fn(),
      findById: jest.fn().mockResolvedValue(user),
      listByRole: jest.fn(),
      update: jest.fn().mockResolvedValue({ ...user, mustChangePassword: false }),
    } as unknown as jest.Mocked<UserRepository>;
    const passwordHasher = { hash: jest.fn().mockResolvedValue("new-hash"), verify: jest.fn() } as unknown as PasswordHasher;
    const pendingAuthTokenService = {
      verify: jest.fn().mockReturnValue({ userId: "user-1", stage: "CHANGE_PASSWORD" }),
      sign: jest.fn().mockReturnValue("new-pending-token"),
    } as unknown as PendingAuthTokenService;
    const recordAuditEvent = { execute: jest.fn() } as unknown as RecordAuditEventUseCase;

    const useCase = new ChangePasswordUseCase(userRepository, passwordHasher, pendingAuthTokenService, recordAuditEvent);
    const result = await useCase.execute({ pendingAuthToken: "token", newPassword: "nuevaContraseñaSegura" }, "1.2.3.4", "jest");

    expect(userRepository.update).toHaveBeenCalledWith("user-1", {
      passwordHash: "new-hash",
      mustChangePassword: false,
    });
    expect(recordAuditEvent.execute).toHaveBeenCalledWith(
      expect.objectContaining({ action: "PASSWORD_CHANGED", ip: "1.2.3.4", userAgent: "jest" }),
    );
    expect(result.status).toBe("TOTP_ENROLLMENT_REQUIRED");
  });

  it("rechaza un pendingAuthToken cuyo stage no es CHANGE_PASSWORD", async () => {
    const userRepository = {
      create: jest.fn(),
      findByEmail: jest.fn(),
      findById: jest.fn(),
      listByRole: jest.fn(),
      update: jest.fn(),
    } as unknown as jest.Mocked<UserRepository>;
    const passwordHasher = { hash: jest.fn(), verify: jest.fn() } as unknown as PasswordHasher;
    const pendingAuthTokenService = {
      // Un token real de otro paso del flujo (p. ej. ya emitido tras un login completo)
      // decodifica a un stage distinto — nunca debe alcanzar la lógica de negocio.
      verify: jest.fn().mockReturnValue({ userId: "user-1", stage: "VERIFY" }),
      sign: jest.fn(),
    } as unknown as PendingAuthTokenService;
    const recordAuditEvent = { execute: jest.fn() } as unknown as RecordAuditEventUseCase;

    const useCase = new ChangePasswordUseCase(userRepository, passwordHasher, pendingAuthTokenService, recordAuditEvent);

    await expect(useCase.execute({ pendingAuthToken: "token", newPassword: "nuevaContraseñaSegura" })).rejects.toThrow(
      UnauthorizedException,
    );
    expect(userRepository.findById).not.toHaveBeenCalled();
  });
});
