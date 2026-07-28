import { validatePasswordStrength } from "./validate-password-strength";

describe("validatePasswordStrength", () => {
  it("acepta una contraseña de 12 o más caracteres", () => {
    expect(() => validatePasswordStrength("doceCaracteres")).not.toThrow();
  });

  it("rechaza una contraseña de menos de 12 caracteres", () => {
    expect(() => validatePasswordStrength("corta")).toThrow("mínimo 12 caracteres");
  });
});
