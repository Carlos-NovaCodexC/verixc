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
  /**
   * Marca el token como usado únicamente si existe, pertenece a `userId`, no ha sido
   * usado y no ha expirado, todo en una sola operación atómica a nivel de base de
   * datos (compare-and-swap). Devuelve true si esta llamada fue la que lo marcó como
   * usado; false en cualquier otro caso (no existe, pertenece a otro usuario, ya
   * estaba usado, o expiró).
   */
  markUsedIfUnused(tokenHash: string, userId: string): Promise<boolean>;
}
