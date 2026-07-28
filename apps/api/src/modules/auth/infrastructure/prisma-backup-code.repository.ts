import { Inject, Injectable } from "@nestjs/common";
import { PrismaService } from "../../../core/prisma/prisma.service";
import { BackupCode, BackupCodeRepository } from "../domain/backup-code.repository";

@Injectable()
export class PrismaBackupCodeRepository implements BackupCodeRepository {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async createMany(userId: string, codeHashes: string[]): Promise<void> {
    await this.prisma.backupCode.createMany({
      data: codeHashes.map((codeHash) => ({ userId, codeHash })),
    });
  }

  findUnusedByUser(userId: string): Promise<BackupCode[]> {
    return this.prisma.backupCode.findMany({ where: { userId, usedAt: null } });
  }

  async markUsed(id: string): Promise<void> {
    await this.prisma.backupCode.update({ where: { id }, data: { usedAt: new Date() } });
  }
}
