import { ExecutionContext, UnauthorizedException } from "@nestjs/common";
import { hashOpaqueToken } from "../../../shared/security/hash-opaque-token";
import { StepUpTokenRepository } from "../domain/step-up-token.repository";
import { StepUpGuard } from "./step-up.guard";

function contextWithBody(body: Record<string, unknown>): ExecutionContext {
  const request = { body, headers: {} };
  return { switchToHttp: () => ({ getRequest: () => request }) } as unknown as ExecutionContext;
}

describe("StepUpGuard", () => {
  it("permite el paso si markUsedIfUnused confirma que el token era válido y no usado", async () => {
    const repository: jest.Mocked<StepUpTokenRepository> = {
      create: jest.fn(),
      findByTokenHash: jest.fn(),
      markUsed: jest.fn(),
      markUsedIfUnused: jest.fn().mockResolvedValue(true),
    };
    const guard = new StepUpGuard(repository);

    const result = await guard.canActivate(contextWithBody({ stepUpToken: "plain-token" }));

    expect(result).toBe(true);
    expect(repository.markUsedIfUnused).toHaveBeenCalledWith(hashOpaqueToken("plain-token"));
  });

  it("rechaza cuando markUsedIfUnused devuelve false (inválido, expirado o ya usado)", async () => {
    const repository: jest.Mocked<StepUpTokenRepository> = {
      create: jest.fn(),
      findByTokenHash: jest.fn(),
      markUsed: jest.fn(),
      markUsedIfUnused: jest.fn().mockResolvedValue(false),
    };
    const guard = new StepUpGuard(repository);
    await expect(guard.canActivate(contextWithBody({ stepUpToken: "plain-token" }))).rejects.toThrow(UnauthorizedException);
  });

  it("rechaza si falta el stepUpToken", async () => {
    const repository = {
      create: jest.fn(),
      findByTokenHash: jest.fn(),
      markUsed: jest.fn(),
      markUsedIfUnused: jest.fn(),
    } as unknown as StepUpTokenRepository;
    const guard = new StepUpGuard(repository);
    await expect(guard.canActivate(contextWithBody({}))).rejects.toThrow(UnauthorizedException);
  });

  it("garantiza un solo uso: la segunda invocación con el mismo token es rechazada", async () => {
    // Simula el comportamiento real de la base de datos: el updateMany condicional
    // solo puede satisfacer el WHERE usedAt IS NULL para una de dos llamadas.
    const markUsedIfUnused = jest.fn().mockResolvedValueOnce(true).mockResolvedValueOnce(false);
    const repository: jest.Mocked<StepUpTokenRepository> = {
      create: jest.fn(),
      findByTokenHash: jest.fn(),
      markUsed: jest.fn(),
      markUsedIfUnused,
    };
    const guard = new StepUpGuard(repository);

    const firstResult = await guard.canActivate(contextWithBody({ stepUpToken: "plain-token" }));
    expect(firstResult).toBe(true);

    await expect(guard.canActivate(contextWithBody({ stepUpToken: "plain-token" }))).rejects.toThrow(UnauthorizedException);

    expect(markUsedIfUnused).toHaveBeenCalledTimes(2);
  });
});
