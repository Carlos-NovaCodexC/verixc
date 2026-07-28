import { Injectable } from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import { ConfigService } from "@nestjs/config";

export interface PendingAuthPayload {
  userId: string;
}

@Injectable()
export class PendingAuthTokenService {
  private readonly jwt: JwtService;

  constructor(secretOrConfig: string | ConfigService) {
    const secret =
      typeof secretOrConfig === "string"
        ? secretOrConfig
        : secretOrConfig.getOrThrow<string>("PENDING_AUTH_SECRET");
    this.jwt = new JwtService({ secret, signOptions: { expiresIn: "5m" } });
  }

  sign(userId: string): string {
    return this.jwt.sign({ userId } satisfies PendingAuthPayload);
  }

  verify(token: string): PendingAuthPayload {
    return this.jwt.verify<PendingAuthPayload>(token);
  }
}
