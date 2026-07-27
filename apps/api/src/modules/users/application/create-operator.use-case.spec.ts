import { Role } from "@verixc/shared";
import { PasswordHasher } from "../../../shared/security/password-hasher";
import { RecordAuditEventUseCase } from "../../audit/application/record-audit-event.use-case";
import { UserRepository } from "../domain/user.repository";
import { CreateOperatorUseCase } from "./create-operator.use-case";

describe("CreateOperatorUseCase", () => {
  it("crea un Operador con contraseña temporal y mustChangePassword=true", async () => {
    const userRepository: jest.Mocked<UserRepository> = {
      create: jest.fn().mockImplementation(async (input) => ({
        id: "operator-1",
        ...input,
        totpSecret: null,
        totpEnabled: false,
        mustChangePassword: true,
        isActive: true,
        lastLoginAt: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      })),
      findByEmail: jest.fn(),
      findById: jest.fn(),
      listByRole: jest.fn(),
      update: jest.fn(),
    };
    const passwordHasher = { hash: jest.fn().mockResolvedValue("hashed"), verify: jest.fn() } as unknown as PasswordHasher;
    const recordAuditEvent = { execute: jest.fn() } as unknown as RecordAuditEventUseCase;

    const useCase = new CreateOperatorUseCase(userRepository, passwordHasher, recordAuditEvent);
    const result = await useCase.execute({ email: "nuevo-operador@verixc.local" }, "super-admin-1");

    expect(result.operatorId).toBe("operator-1");
    expect(result.temporaryPassword.length).toBeGreaterThanOrEqual(16);
    expect(userRepository.create).toHaveBeenCalledWith(
      expect.objectContaining({ email: "nuevo-operador@verixc.local", role: Role.OPERATOR, mustChangePassword: true }),
    );
    expect(recordAuditEvent.execute).toHaveBeenCalledWith(
      expect.objectContaining({ action: "USER_CREATED", actorUserId: "super-admin-1", entityId: "operator-1" }),
    );
  });
});
