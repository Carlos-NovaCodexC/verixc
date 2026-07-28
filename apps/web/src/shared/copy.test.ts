import { describe, expect, it } from "vitest";
import { copy } from "./copy";

describe("copy", () => {
  it("expone los textos del flujo de login", () => {
    expect(copy.login.title).toBe("VERIXC");
    expect(copy.login.submit).toBe("Ingresar");
  });

  it("expone los textos de error compartidos", () => {
    expect(copy.common.loading).toBe("Cargando…");
  });

  it("expone los textos propios del enrolamiento TOTP, distintos del loading genérico", () => {
    expect(copy.enrollTotp.generatingCode).toBe("Generando código…");
    expect(copy.enrollTotp.enrollError).toBe(
      "No se pudo generar el código de verificación. Vuelve a intentarlo desde el inicio de sesión.",
    );
  });
});
