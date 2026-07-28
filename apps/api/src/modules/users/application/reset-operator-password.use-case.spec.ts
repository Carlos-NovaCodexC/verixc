import { Role } from "@verixc/shared";
import { PasswordHasher } from "../../../shared/security/password-hasher";
import { RefreshTokenRepository } from "../../auth/domain/refresh-token.repository";
import { RecordAuditEventUseCase } from "../../audit/application/record-audit-event.use-case";
import { User } from "../domain/user";
import { UserRepository } from "../domain/user.repository";
import { ResetOperatorPasswordUseCase } from "./reset-operator-password.use-case";

const operator: User = {
  id: "operator-1",
  email: "operador@verixc.local",
  passwordHash: "old-hash",
  role: Role.OPERATOR,
  totpSecret: "encrypted-secret",
  totpEnabled: true,
  mustChangePassword: false,
  isActive: true,
  lastLoginAt: new Date(),
  createdAt: new Date(),
  updatedAt: new Date(),
};

describe("ResetOperatorPasswordUseCase", () => {
  it("genera contraseña temporal, fuerza cambio, revoca sesiones y audita", async () => {
    const userRepository: jest.Mocked<UserRepository> = {
      create: jest.fn(),
      findByEmail: jest.fn(),
      findById: jest.fn().mockResolvedValue(operator),
      listByRole: jest.fn(),
      update: jest.fn().mockResolvedValue({ ...operator, mustChangePassword: true }),
    };
    const refreshTokenRepository: jest.Mocked<RefreshTokenRepository> = {
      create: jest.fn(),
      findByTokenHash: jest.fn(),
      revoke: jest.fn(),
      revokeAllForUser: jest.fn(),
    };
    const passwordHasher = { hash: jest.fn().mockResolvedValue("new-hash"), verify: jest.fn() } as unknown as PasswordHasher;
    const recordAuditEvent = { execute: jest.fn() } as unknown as RecordAuditEventUseCase;

    const useCase = new ResetOperatorPasswordUseCase(
      userRepository,
      refreshTokenRepository,
      passwordHasher,
      recordAuditEvent,
    );
    const result = await useCase.execute("operator-1", "super-admin-1");

    expect(result.temporaryPassword.length).toBeGreaterThanOrEqual(16);
    expect(userRepository.update).toHaveBeenCalledWith("operator-1", {
      passwordHash: "new-hash",
      mustChangePassword: true,
    });
    expect(refreshTokenRepository.revokeAllForUser).toHaveBeenCalledWith("operator-1");
    expect(recordAuditEvent.execute).toHaveBeenCalledWith(
      expect.objectContaining({ action: "USER_PASSWORD_RESET", actorUserId: "super-admin-1", entityId: "operator-1" }),
    );
  });
});
