import { PasswordHasher } from "./password-hasher";

describe("PasswordHasher", () => {
  const hasher = new PasswordHasher();

  it("verifica correctamente una contraseña contra su hash", async () => {
    const hash = await hasher.hash("Sup3rS3gura!2026");
    expect(await hasher.verify(hash, "Sup3rS3gura!2026")).toBe(true);
  });

  it("rechaza una contraseña incorrecta", async () => {
    const hash = await hasher.hash("Sup3rS3gura!2026");
    expect(await hasher.verify(hash, "otra-cosa")).toBe(false);
  });

  it("nunca produce el mismo hash dos veces (salt aleatorio)", async () => {
    const a = await hasher.hash("Sup3rS3gura!2026");
    const b = await hasher.hash("Sup3rS3gura!2026");
    expect(a).not.toBe(b);
  });
});
