import { ExecutionContext, UnauthorizedException } from "@nestjs/common";
import { Role } from "@verixc/shared";
import { hashOpaqueToken } from "../../../shared/security/hash-opaque-token";
import { StepUpTokenRepository } from "../domain/step-up-token.repository";
import { StepUpGuard } from "./step-up.guard";

const USER_ID = "user-1";

function contextWithBody(body: Record<string, unknown>, user: { id: string; role: Role } | null = { id: USER_ID, role: Role.SUPER_ADMIN }): ExecutionContext {
  const request = { body, headers: {}, user: user ?? undefined };
  return { switchToHttp: () => ({ getRequest: () => request }) } as unknown as ExecutionContext;
}

describe("StepUpGuard", () => {
  it("permite el paso si markUsedIfUnused confirma que el token era válido, no usado y del usuario autenticado", async () => {
    const repository: jest.Mocked<StepUpTokenRepository> = {
      create: jest.fn(),
      findByTokenHash: jest.fn(),
      markUsed: jest.fn(),
      markUsedIfUnused: jest.fn().mockResolvedValue(true),
    };
    const guard = new StepUpGuard(repository);

    const result = await guard.canActivate(contextWithBody({ stepUpToken: "plain-token" }));

    expect(result).toBe(true);
    expect(repository.markUsedIfUnused).toHaveBeenCalledWith(hashOpaqueToken("plain-token"), USER_ID);
  });

  it("rechaza cuando markUsedIfUnused devuelve false (inválido, expirado, ya usado o de otro usuario)", async () => {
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

  it("rechaza si no hay usuario autenticado en la request (StepUpGuard usado sin JwtAuthGuard antes)", async () => {
    const repository = {
      create: jest.fn(),
      findByTokenHash: jest.fn(),
      markUsed: jest.fn(),
      markUsedIfUnused: jest.fn(),
    } as unknown as StepUpTokenRepository;
    const guard = new StepUpGuard(repository);
    await expect(guard.canActivate(contextWithBody({ stepUpToken: "plain-token" }, null))).rejects.toThrow(UnauthorizedException);
    expect(repository.markUsedIfUnused).not.toHaveBeenCalled();
  });

  it("un stepUpToken válido perteneciente a otro usuario es rechazado (no se ata solo al hash)", async () => {
    // markUsedIfUnused ya incluye userId en su WHERE atómico — simula el caso real:
    // el token existe y no expiró, pero pertenece a un usuario distinto del autenticado.
    const repository: jest.Mocked<StepUpTokenRepository> = {
      create: jest.fn(),
      findByTokenHash: jest.fn(),
      markUsed: jest.fn(),
      markUsedIfUnused: jest.fn().mockResolvedValue(false),
    };
    const guard = new StepUpGuard(repository);

    await expect(
      guard.canActivate(contextWithBody({ stepUpToken: "plain-token" }, { id: "otro-usuario", role: Role.SUPER_ADMIN })),
    ).rejects.toThrow(UnauthorizedException);
    expect(repository.markUsedIfUnused).toHaveBeenCalledWith(hashOpaqueToken("plain-token"), "otro-usuario");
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
