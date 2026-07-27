import { Injectable } from "@nestjs/common";
import { authenticator } from "otplib";

@Injectable()
export class TotpService {
  generateSecret(): string {
    return authenticator.generateSecret();
  }

  verifyCode(secret: string, code: string): boolean {
    try {
      return authenticator.verify({ token: code, secret });
    } catch {
      return false;
    }
  }

  buildOtpAuthUri(secret: string, email: string): string {
    return authenticator.keyuri(email, "VERIXC", secret);
  }
}
