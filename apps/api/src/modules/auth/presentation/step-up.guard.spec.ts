import { ExecutionContext, UnauthorizedException } from "@nestjs/common";
import { hashOpaqueToken } from "../../../shared/security/hash-opaque-token";
import { StepUpTokenRepository } from "../domain/step-up-token.repository";
import { StepUpGuard } from "./step-up.guard";

function contextWithBody(body: Record<string, unknown>): ExecutionContext {
  const request = { body, headers: {} };
  return { switchToHttp: () => ({ getRequest: () => request }) } as unknown as ExecutionContext;
}

describe("StepUpGuard", () => {
  it("permite el paso y marca el token como usado si es válido y no ha sido usado", async () => {
    const repository: jest.Mocked<StepUpTokenRepository> = {
      create: jest.fn(),
      findByTokenHash: jest.fn().mockResolvedValue({ id: "sut-1", usedAt: null, expiresAt: new Date(Date.now() + 60_000) }),
      markUsed: jest.fn(),
    };
    const guard = new StepUpGuard(repository);

    const result = await guard.canActivate(contextWithBody({ stepUpToken: "plain-token" }));

    expect(result).toBe(true);
    expect(repository.markUsed).toHaveBeenCalledWith("sut-1");
  });

  it("rechaza un token ya usado", async () => {
    const repository: jest.Mocked<StepUpTokenRepository> = {
      create: jest.fn(),
      findByTokenHash: jest.fn().mockResolvedValue({ id: "sut-1", usedAt: new Date(), expiresAt: new Date(Date.now() + 60_000) }),
      markUsed: jest.fn(),
    };
    const guard = new StepUpGuard(repository);
    await expect(guard.canActivate(contextWithBody({ stepUpToken: "plain-token" }))).rejects.toThrow(UnauthorizedException);
  });

  it("rechaza si falta el stepUpToken", async () => {
    const repository = { create: jest.fn(), findByTokenHash: jest.fn(), markUsed: jest.fn() } as unknown as StepUpTokenRepository;
    const guard = new StepUpGuard(repository);
    await expect(guard.canActivate(contextWithBody({}))).rejects.toThrow(UnauthorizedException);
  });
});
