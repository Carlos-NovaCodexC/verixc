import { validateEmail } from "./user";

describe("validateEmail", () => {
  it("acepta un email válido", () => {
    expect(() => validateEmail("admin@verixc.com")).not.toThrow();
  });

  it("rechaza un string sin arroba", () => {
    expect(() => validateEmail("no-es-un-email")).toThrow("email inválido");
  });
});
