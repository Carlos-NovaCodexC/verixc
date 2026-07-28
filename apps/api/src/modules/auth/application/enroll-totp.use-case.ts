import { Inject, Injectable, NotFoundException, UnauthorizedException } from "@nestjs/common";
import { SecretCipher } from "../../../shared/security/secret-cipher";
import { TotpService } from "../../../shared/security/totp.service";
import { USER_REPOSITORY, UserRepository } from "../../users/domain/user.repository";
import { PendingAuthTokenService } from "../infrastructure/pending-auth-token.service";

export interface EnrollTotpInput {
  pendingAuthToken: string;
}

@Injectable()
export class EnrollTotpUseCase {
  constructor(
    @Inject(USER_REPOSITORY) private readonly userRepository: UserRepository,
    private readonly pendingAuthTokenService: PendingAuthTokenService,
    private readonly totpService: TotpService,
    private readonly secretCipher: SecretCipher,
  ) {}

  async execute(input: EnrollTotpInput): Promise<{ secret: string; otpAuthUri: string }> {
    let userId: string;
    try {
      const payload = this.pendingAuthTokenService.verify(input.pendingAuthToken);
      if (payload.stage !== "ENROLL") throw new Error("stage inválido");
      userId = payload.userId;
    } catch {
      throw new UnauthorizedException("pendingAuthToken inválido o expirado");
    }

    const user = await this.userRepository.findById(userId);
    if (!user) throw new NotFoundException("usuario no encontrado");

    if (user.totpEnabled) {
      throw new UnauthorizedException("el usuario ya tiene 2FA activo");
    }

    const secret = this.totpService.generateSecret();
    await this.userRepository.update(userId, { totpSecret: this.secretCipher.encrypt(secret) });

    return { secret, otpAuthUri: this.totpService.buildOtpAuthUri(secret, user.email) };
  }
}
