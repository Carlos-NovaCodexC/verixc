export interface NewRefreshToken {
  userId: string;
  tokenHash: string;
  expiresAt: Date;
  ip?: string | null;
  userAgent?: string | null;
}

export interface RefreshToken extends NewRefreshToken {
  id: string;
  revokedAt: Date | null;
  createdAt: Date;
}
