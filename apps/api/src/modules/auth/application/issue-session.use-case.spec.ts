import { Role } from "@verixc/shared";
import { RecordAuditEventUseCase } from "../../audit/application/record-audit-event.use-case";
import { User } from "../../users/domain/user";
import { UserRepository } from "../../users/domain/user.repository";
import { AccessTokenService } from "../infrastructure/access-token.service";
import { RefreshTokenRepository } from "../domain/refresh-token.repository";
import { IssueSessionUseCase } from "./issue-session.use-case";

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

describe("IssueSessionUseCase", () => {
  it("emite accessToken y refreshToken, persiste el hash, y marca lastLoginAt", async () => {
    const accessTokenService = { sign: jest.fn().mockReturnValue("access-token"), verify: jest.fn() } as unknown as AccessTokenService;
    const refreshTokenRepository: jest.Mocked<RefreshTokenRepository> = {
      create: jest.fn().mockResolvedValue({ id: "rt-1" }),
      findByTokenHash: jest.fn(),
      revoke: jest.fn(),
      revokeAllForUser: jest.fn(),
    };
    const userRepository = { update: jest.fn() } as unknown as jest.Mocked<UserRepository>;
    const recordAuditEvent = { execute: jest.fn() } as unknown as RecordAuditEventUseCase;

    const useCase = new IssueSessionUseCase(accessTokenService, refreshTokenRepository, userRepository, recordAuditEvent);
    const result = await useCase.execute(user, "127.0.0.1", "jest");

    expect(result.accessToken).toBe("access-token");
    expect(result.refreshToken).toEqual(expect.any(String));
    expect(refreshTokenRepository.create).toHaveBeenCalledWith(
      expect.objectContaining({ userId: "user-1", ip: "127.0.0.1", userAgent: "jest" }),
    );
    expect(userRepository.update).toHaveBeenCalledWith("user-1", { lastLoginAt: expect.any(Date) });
    expect(recordAuditEvent.execute).toHaveBeenCalledWith(expect.objectContaining({ action: "LOGIN_SUCCESS" }));
  });
});
