import { describe, expect, it } from "vitest";
import { resolveRedirect } from "./resolve-redirect";

describe("resolveRedirect", () => {
  it("no redirige mientras está LOADING", () => {
    expect(resolveRedirect("LOADING", "/cualquier-cosa")).toBeNull();
  });

  it("fuerza /login si no está autenticado y no está ya en /login", () => {
    expect(resolveRedirect("UNAUTHENTICATED", "/")).toBe("/login");
    expect(resolveRedirect("UNAUTHENTICATED", "/login")).toBeNull();
  });

  it("fuerza /change-password si hay contraseña temporal pendiente", () => {
    expect(resolveRedirect("CHANGE_PASSWORD_REQUIRED", "/")).toBe("/change-password");
    expect(resolveRedirect("CHANGE_PASSWORD_REQUIRED", "/change-password")).toBeNull();
  });

  it("fuerza /2fa/enroll si falta enrolamiento", () => {
    expect(resolveRedirect("TOTP_ENROLLMENT_REQUIRED", "/")).toBe("/2fa/enroll");
  });

  it("fuerza /2fa/verify si falta verificación", () => {
    expect(resolveRedirect("TOTP_VERIFICATION_REQUIRED", "/")).toBe("/2fa/verify");
  });

  it("saca a un usuario ya autenticado de cualquier pantalla de gate, hacia /", () => {
    expect(resolveRedirect("AUTHENTICATED", "/login")).toBe("/");
    expect(resolveRedirect("AUTHENTICATED", "/2fa/verify")).toBe("/");
  });

  it("no redirige a un usuario autenticado dentro de la app", () => {
    expect(resolveRedirect("AUTHENTICATED", "/")).toBeNull();
    expect(resolveRedirect("AUTHENTICATED", "/users")).toBeNull();
  });
});
