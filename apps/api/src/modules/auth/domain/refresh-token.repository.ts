import { NewRefreshToken, RefreshToken } from "./refresh-token";

export const REFRESH_TOKEN_REPOSITORY = Symbol("RefreshTokenRepository");

export interface RefreshTokenRepository {
  create(input: NewRefreshToken): Promise<RefreshToken>;
  findByTokenHash(tokenHash: string): Promise<RefreshToken | null>;
  revoke(id: string): Promise<void>;
  revokeAllForUser(userId: string): Promise<void>;
}
