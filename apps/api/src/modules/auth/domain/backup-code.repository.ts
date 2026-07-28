export interface BackupCode {
  id: string;
  userId: string;
  codeHash: string;
  usedAt: Date | null;
}

export const BACKUP_CODE_REPOSITORY = Symbol("BackupCodeRepository");

export interface BackupCodeRepository {
  createMany(userId: string, codeHashes: string[]): Promise<void>;
  findUnusedByUser(userId: string): Promise<BackupCode[]>;
  markUsed(id: string): Promise<void>;
}
