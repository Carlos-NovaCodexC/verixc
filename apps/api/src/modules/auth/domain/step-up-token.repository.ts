export interface NewStepUpToken {
  userId: string;
  tokenHash: string;
  expiresAt: Date;
}

export interface StepUpToken extends NewStepUpToken {
  id: string;
  usedAt: Date | null;
  createdAt: Date;
}

export const STEP_UP_TOKEN_REPOSITORY = Symbol("StepUpTokenRepository");

export interface StepUpTokenRepository {
  create(input: NewStepUpToken): Promise<StepUpToken>;
  findByTokenHash(tokenHash: string): Promise<StepUpToken | null>;
  markUsed(id: string): Promise<void>;
}
