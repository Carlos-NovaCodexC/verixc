import { generateTemporaryPassword } from "./generate-temporary-password";

describe("generateTemporaryPassword", () => {
  it("genera contraseñas de al menos 16 caracteres", () => {
    expect(generateTemporaryPassword().length).toBeGreaterThanOrEqual(16);
  });

  it("nunca genera la misma contraseña dos veces", () => {
    expect(generateTemporaryPassword()).not.toBe(generateTemporaryPassword());
  });
});
