import { Global, Module } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { PasswordHasher } from "./password-hasher";
import { SecretCipher } from "./secret-cipher";
import { TotpService } from "./totp.service";

@Global()
@Module({
  providers: [
    PasswordHasher,
    TotpService,
    {
      provide: SecretCipher,
      useFactory: (config: ConfigService) => new SecretCipher(config.getOrThrow("TOTP_ENCRYPTION_KEY")),
      inject: [ConfigService],
    },
  ],
  exports: [PasswordHasher, TotpService, SecretCipher],
})
export class SecurityModule {}
