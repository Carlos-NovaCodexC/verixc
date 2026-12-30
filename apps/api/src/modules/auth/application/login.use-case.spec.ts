import { UnauthorizedException } from "@nestjs/common";
import { Role } from "@verixc/shared";
import { PasswordHasher } from "../../../shared/security/password-hasher";
import { RecordAuditEventUseCase } from "../../audit/application/record-audit-event.use-case";
import { User } from "../../users/domain/user";
import { UserRepository } from "../../users/domain/user.repository";
import { PendingAuthTokenService } from "../infrastructure/pending-auth-token.service";
import { LoginUseCase } from "./login.use-case";

function buildUser(overrides: Partial<User> = {}): User {
  return {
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
    ...overrides,
  };
}

function buildDeps(user: User | null) {
  const userRepository = {
    create: jest.fn(),
    findByEmail: jest.fn().mockResolvedValue(user),
    findById: jest.fn(),
    listByRole: jest.fn(),
    update: jest.fn(),
  } as unknown as jest.Mocked<UserRepository>;
  const passwordHasher = { hash: jest.fn(), verify: jest.fn().mockResolvedValue(true) } as unknown as PasswordHasher;
  const pendingAuthTokenService = { sign: jest.fn().mockReturnValue("pending-token"), verify: jest.fn() } as unknown as PendingAuthTokenService;
  const recordAuditEvent = { execute: jest.fn() } as unknown as RecordAuditEventUseCase;
  return { userRepository, passwordHasher, pendingAuthTokenService, recordAuditEvent };
}

describe("LoginUseCase", () => {
  it("rechaza si el usuario no existe", async () => {
    const deps = buildDeps(null);
    const useCase = new LoginUseCase(deps.userRepository, deps.passwordHasher, deps.pendingAuthTokenService, deps.recordAuditEvent);
    await expect(useCase.execute({ email: "x@verixc.local", password: "x" })).rejects.toThrow(UnauthorizedException);
  });

  it("audita LOGIN_FAILURE (sin actor) con ip y userAgent cuando el usuario no existe o está inactivo", async () => {
    const deps = buildDeps(null);
    const useCase = new LoginUseCase(deps.userRepository, deps.passwordHasher, deps.pendingAuthTokenService, deps.recordAuditEvent);
    await expect(useCase.execute({ email: "x@verixc.local", password: "x" }, "1.2.3.4", "jest")).rejects.toThrow(UnauthorizedException);
    expect(deps.recordAuditEvent.execute).toHaveBeenCalledWith(
      expect.objectContaining({
        actorUserId: null, action: "LOGIN_FAILURE", entityType: "User", entityId: null, ip: "1.2.3.4", userAgent: "jest",
        metadata: expect.objectContaining({ reason: "USER_NOT_FOUND_OR_INACTIVE" }),
      }),
    );
  });

  it("rechaza y audita LOGIN_FAILURE si la contraseña es incorrecta", async () => {
    const deps = buildDeps(buildUser());
    (deps.passwordHasher.verify as jest.Mock).mockResolvedValue(false);
    const useCase = new LoginUseCase(deps.userRepository, deps.passwordHasher, deps.pendingAuthTokenService, deps.recordAuditEvent);
    await expect(useCase.execute({ email: "admin@verixc.local", password: "mala" })).rejects.toThrow(UnauthorizedException);
    expect(deps.recordAuditEvent.execute).toHaveBeenCalledWith(expect.objectContaining({ action: "LOGIN_FAILURE" }));
  });

  it("exige cambio de contraseña si mustChangePassword=true", async () => {
    const deps = buildDeps(buildUser({ mustChangePassword: true }));
    const useCase = new LoginUseCase(deps.userRepository, deps.passwordHasher, deps.pendingAuthTokenService, deps.recordAuditEvent);
    const result = await useCase.execute({ email: "admin@verixc.local", password: "ok" });
    expect(result.status).toBe("CHANGE_PASSWORD_REQUIRED");
  });

  it("exige enrolamiento 2FA si totpEnabled=false y no hay cambio de contraseña pendiente", async () => {
    const deps = buildDeps(buildUser({ totpEnabled: false }));
    const useCase = new LoginUseCase(deps.userRepository, deps.passwordHasher, deps.pendingAuthTokenService, deps.recordAuditEvent);
    const result = await useCase.execute({ email: "admin@verixc.local", password: "ok" });
    expect(result.status).toBe("TOTP_ENROLLMENT_REQUIRED");
  });

  it("exige verificación 2FA si la cuenta ya está completamente configurada", async () => {
    const deps = buildDeps(buildUser({ totpEnabled: true }));
    const useCase = new LoginUseCase(deps.userRepository, deps.passwordHasher, deps.pendingAuthTokenService, deps.recordAuditEvent);
    const result = await useCase.execute({ email: "admin@verixc.local", password: "ok" });
    expect(result.status).toBe("TOTP_VERIFICATION_REQUIRED");
  });
});
