import { ExecutionContext } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { Role } from "@verixc/shared";
import { IS_PUBLIC_KEY } from "./public.decorator";
import { RolesGuard } from "./roles.guard";

function contextWithUserRole(role: Role): ExecutionContext {
  const request = { user: { id: "user-1", role } };
  return {
    switchToHttp: () => ({ getRequest: () => request }),
    getHandler: () => ({}),
    getClass: () => ({}),
  } as unknown as ExecutionContext;
}

function reflectorWith(roles: Role[] | undefined, isPublic = false): Reflector {
  return {
    getAllAndOverride: jest.fn().mockImplementation((key: string) => (key === IS_PUBLIC_KEY ? isPublic : roles)),
  } as unknown as Reflector;
}

describe("RolesGuard", () => {
  it("permite el paso si el rol del usuario está en la lista requerida", () => {
    const reflector = reflectorWith([Role.SUPER_ADMIN]);
    const guard = new RolesGuard(reflector);
    expect(guard.canActivate(contextWithUserRole(Role.SUPER_ADMIN))).toBe(true);
  });

  it("rechaza si el rol del usuario no está en la lista requerida", () => {
    const reflector = reflectorWith([Role.SUPER_ADMIN]);
    const guard = new RolesGuard(reflector);
    expect(guard.canActivate(contextWithUserRole(Role.OPERATOR))).toBe(false);
  });

  it("DENIEGA por defecto si el endpoint no declara @Roles() ni @Public()", () => {
    const reflector = reflectorWith(undefined);
    const guard = new RolesGuard(reflector);
    expect(guard.canActivate(contextWithUserRole(Role.OPERATOR))).toBe(false);
  });

  it("DENIEGA si @Roles() está vacío", () => {
    const reflector = reflectorWith([]);
    const guard = new RolesGuard(reflector);
    expect(guard.canActivate(contextWithUserRole(Role.SUPER_ADMIN))).toBe(false);
  });

  it("DENIEGA si no hay usuario autenticado en la petición, aunque haya @Roles()", () => {
    const reflector = reflectorWith([Role.SUPER_ADMIN]);
    const guard = new RolesGuard(reflector);
    const ctx = {
      switchToHttp: () => ({ getRequest: () => ({}) }),
      getHandler: () => ({}),
      getClass: () => ({}),
    } as unknown as ExecutionContext;
    expect(guard.canActivate(ctx)).toBe(false);
  });

  it("permite el paso si el endpoint es @Public()", () => {
    const reflector = reflectorWith(undefined, true);
    const guard = new RolesGuard(reflector);
    expect(guard.canActivate(contextWithUserRole(Role.OPERATOR))).toBe(true);
  });
});
