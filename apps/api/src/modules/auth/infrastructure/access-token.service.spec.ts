import { JwtService } from "@nestjs/jwt";
import { Role } from "@verixc/shared";
import { AccessTokenService } from "./access-token.service";

describe("AccessTokenService", () => {
  const jwtService = new JwtService({ secret: "test-secret", signOptions: { expiresIn: "15m" } });
  const service = new AccessTokenService(jwtService);

  it("firma y luego verifica el mismo payload", () => {
    const token = service.sign({ sub: "user-1", role: Role.SUPER_ADMIN });
    const payload = service.verify(token);
    expect(payload.sub).toBe("user-1");
    expect(payload.role).toBe(Role.SUPER_ADMIN);
  });

  it("lanza al verificar un token inválido", () => {
    expect(() => service.verify("token-invalido")).toThrow();
  });
});
