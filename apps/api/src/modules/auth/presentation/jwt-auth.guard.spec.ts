import { ExecutionContext, UnauthorizedException } from "@nestjs/common";
import { Role } from "@verixc/shared";
import { AccessTokenService } from "../infrastructure/access-token.service";
import { JwtAuthGuard } from "./jwt-auth.guard";

function contextWithHeader(authorization?: string): ExecutionContext {
  const request: { headers: Record<string, string>; user?: unknown } = {
    headers: authorization ? { authorization } : {},
  };
  return {
    switchToHttp: () => ({ getRequest: () => request }),
  } as unknown as ExecutionContext;
}

describe("JwtAuthGuard", () => {
  const tokenService = { verify: jest.fn() } as unknown as AccessTokenService;
  const guard = new JwtAuthGuard(tokenService);

  afterEach(() => jest.resetAllMocks());

  it("permite el paso y adjunta el usuario si el token es válido", () => {
    (tokenService.verify as jest.Mock).mockReturnValue({ sub: "user-1", role: Role.OPERATOR });
    const context = contextWithHeader("Bearer valid-token");

    expect(guard.canActivate(context)).toBe(true);
    expect(context.switchToHttp().getRequest().user).toEqual({ id: "user-1", role: Role.OPERATOR });
  });

  it("rechaza si no hay header Authorization", () => {
    expect(() => guard.canActivate(contextWithHeader())).toThrow(UnauthorizedException);
  });

  it("rechaza si el token es inválido", () => {
    (tokenService.verify as jest.Mock).mockImplementation(() => {
      throw new Error("invalid");
    });
    expect(() => guard.canActivate(contextWithHeader("Bearer bad"))).toThrow(UnauthorizedException);
  });
});
