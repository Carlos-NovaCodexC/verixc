import { PendingAuthTokenService } from "./pending-auth-token.service";

describe("PendingAuthTokenService", () => {
  const service = new PendingAuthTokenService("test-pending-secret");

  it("firma y verifica el mismo userId y stage", () => {
    const token = service.sign("user-1", "VERIFY");
    const payload = service.verify(token);
    expect(payload.userId).toBe("user-1");
    expect(payload.stage).toBe("VERIFY");
  });

  it("lanza al verificar un token inválido", () => {
    expect(() => service.verify("no-es-un-token")).toThrow();
  });

  it("lanza al verificar un token firmado con otro secreto", () => {
    const other = new PendingAuthTokenService("otro-secreto");
    const token = other.sign("user-1", "VERIFY");
    expect(() => service.verify(token)).toThrow();
  });
});
