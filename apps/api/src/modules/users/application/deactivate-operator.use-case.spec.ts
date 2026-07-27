import { ForbiddenException } from "@nestjs/common";
import { Role } from "@verixc/shared";
import { RefreshTokenRepository } from "../../auth/domain/refresh-token.repository";
import { RecordAuditEventUseCase } from "../../audit/application/record-audit-event.use-case";
import { User } from "../domain/user";
import { UserRepository } from "../domain/user.repository";
import { DeactivateOperatorUseCase } from "./deactivate-operator.use-case";

const operator: User = {
  id: "operator-1",
  email: "operador@verixc.local",
  passwordHash: "hash",
  role: Role.OPERATOR,
  totpSecret: null,
  totpEnabled: true,
  mustChangePassword: false,
  isActive: true,
  lastLoginAt: null,
  createdAt: new Date(),
  updatedAt: new Date(),
};

describe("DeactivateOperatorUseCase", () => {
  it("desactiva al Operador, revoca sus sesiones y audita", async () => {
    const userRepository: jest.Mocked<UserRepository> = {
      create: jest.fn(),
      findByEmail: jest.fn(),
      findById: jest.fn().mockResolvedValue(operator),
      listByRole: jest.fn(),
      update: jest.fn().mockResolvedValue({ ...operator, isActive: false }),
    };
    const refreshTokenRepository: jest.Mocked<RefreshTokenRepository> = {
      create: jest.fn(),
      findByTokenHash: jest.fn(),
      revoke: jest.fn(),
      revokeAllForUser: jest.fn(),
    };
    const recordAuditEvent = { execute: jest.fn() } as unknown as RecordAuditEventUseCase;

    const useCase = new DeactivateOperatorUseCase(userRepository, refreshTokenRepository, recordAuditEvent);
    await useCase.execute("operator-1", "super-admin-1");

    expect(userRepository.update).toHaveBeenCalledWith("operator-1", { isActive: false });
    expect(refreshTokenRepository.revokeAllForUser).toHaveBeenCalledWith("operator-1");
    expect(recordAuditEvent.execute).toHaveBeenCalledWith(
      expect.objectContaining({ action: "USER_DEACTIVATED", actorUserId: "super-admin-1", entityId: "operator-1" }),
    );
  });

  it("rechaza si el objetivo no es un Operador", async () => {
    const superAdmin: User = { ...operator, id: "super-admin-2", role: Role.SUPER_ADMIN };
    const userRepository: jest.Mocked<UserRepository> = {
      create: jest.fn(),
      findByEmail: jest.fn(),
      findById: jest.fn().mockResolvedValue(superAdmin),
      listByRole: jest.fn(),
      update: jest.fn(),
    };
    const refreshTokenRepository = {} as RefreshTokenRepository;
    const recordAuditEvent = { execute: jest.fn() } as unknown as RecordAuditEventUseCase;

    const useCase = new DeactivateOperatorUseCase(userRepository, refreshTokenRepository, recordAuditEvent);
    await expect(useCase.execute("super-admin-2", "super-admin-1")).rejects.toThrow(ForbiddenException);
  });
});
