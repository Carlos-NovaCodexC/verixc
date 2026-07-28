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
});
