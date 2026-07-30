import { Inject, Injectable } from "@nestjs/common";
import { PrismaService } from "../../../core/prisma/prisma.service";
import { NewStepUpToken, StepUpToken, StepUpTokenRepository } from "../domain/step-up-token.repository";

@Injectable()
export class PrismaStepUpTokenRepository implements StepUpTokenRepository {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  create(input: NewStepUpToken): Promise<StepUpToken> {
    return this.prisma.stepUpToken.create({ data: input });
  }

  findByTokenHash(tokenHash: string): Promise<StepUpToken | null> {
    return this.prisma.stepUpToken.findFirst({ where: { tokenHash } });
  }

  async markUsed(id: string): Promise<void> {
    await this.prisma.stepUpToken.update({ where: { id }, data: { usedAt: new Date() } });
  }

  async markUsedIfUnused(tokenHash: string, userId: string): Promise<boolean> {
    const result = await this.prisma.stepUpToken.updateMany({
      where: { tokenHash, userId, usedAt: null, expiresAt: { gt: new Date() } },
      data: { usedAt: new Date() },
    });
    return result.count === 1;
  }
}
