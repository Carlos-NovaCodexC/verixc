import { ExecutionContext } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { Role } from "@verixc/shared";
import { RolesGuard } from "./roles.guard";
import { ROLES_KEY } from "./roles.decorator";

function contextWithUserRole(role: Role): ExecutionContext {
  const request = { user: { id: "user-1", role } };
  return {
    switchToHttp: () => ({ getRequest: () => request }),
    getHandler: () => ({}),
    getClass: () => ({}),
  } as unknown as ExecutionContext;
}

describe("RolesGuard", () => {
  it("permite el paso si el rol del usuario está en la lista requerida", () => {
    const reflector = { getAllAndOverride: jest.fn().mockReturnValue([Role.SUPER_ADMIN]) } as unknown as Reflector;
    const guard = new RolesGuard(reflector);
    expect(guard.canActivate(contextWithUserRole(Role.SUPER_ADMIN))).toBe(true);
  });

  it("rechaza si el rol del usuario no está en la lista requerida", () => {
    const reflector = { getAllAndOverride: jest.fn().mockReturnValue([Role.SUPER_ADMIN]) } as unknown as Reflector;
    const guard = new RolesGuard(reflector);
    expect(guard.canActivate(contextWithUserRole(Role.OPERATOR))).toBe(false);
  });

  it("permite el paso si el endpoint no declara @Roles()", () => {
    const reflector = { getAllAndOverride: jest.fn().mockReturnValue(undefined) } as unknown as Reflector;
    const guard = new RolesGuard(reflector);
    expect(guard.canActivate(contextWithUserRole(Role.OPERATOR))).toBe(true);
  });
});
