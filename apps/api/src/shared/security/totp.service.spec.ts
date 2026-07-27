import { authenticator } from "otplib";
import { TotpService } from "./totp.service";

describe("TotpService", () => {
  const service = new TotpService();

  it("genera un secreto válido para otplib", () => {
    const secret = service.generateSecret();
    expect(secret.length).toBeGreaterThan(10);
  });

  it("verifica un código generado con el mismo secreto", () => {
    const secret = service.generateSecret();
    const code = authenticator.generate(secret);
    expect(service.verifyCode(secret, code)).toBe(true);
  });

  it("rechaza un código inválido", () => {
    const secret = service.generateSecret();
    expect(service.verifyCode(secret, "000000")).toBe(false);
  });

  it("construye una URI otpauth:// con el email y el nombre de la app", () => {
    const uri = service.buildOtpAuthUri("ABCDEFGH", "admin@verixc.com");
    expect(uri).toContain("otpauth://totp/");
    expect(uri).toContain("admin%40verixc.com");
    expect(uri).toContain("VERIXC");
  });
});
