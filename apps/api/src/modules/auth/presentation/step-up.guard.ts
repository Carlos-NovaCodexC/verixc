import { CanActivate, ExecutionContext, Inject, Injectable, UnauthorizedException } from "@nestjs/common";
import { hashOpaqueToken } from "../../../shared/security/hash-opaque-token";
import { STEP_UP_TOKEN_REPOSITORY, StepUpTokenRepository } from "../domain/step-up-token.repository";

@Injectable()
export class StepUpGuard implements CanActivate {
  constructor(@Inject(STEP_UP_TOKEN_REPOSITORY) private readonly repository: StepUpTokenRepository) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest();
    const plainToken: string | undefined = request.body?.stepUpToken;
    if (!plainToken) throw new UnauthorizedException("falta stepUpToken");

    const userId: string | undefined = request.user?.id;
    if (!userId) throw new UnauthorizedException("falta usuario autenticado");

    const wasMarked = await this.repository.markUsedIfUnused(hashOpaqueToken(plainToken), userId);
    if (!wasMarked) {
      throw new UnauthorizedException("stepUpToken inválido, expirado, ya usado o de otro usuario");
    }

    return true;
  }
}
