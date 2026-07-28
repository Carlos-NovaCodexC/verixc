export interface AccessTokenPayload {
  sub: string;
  role: "SUPER_ADMIN" | "OPERATOR";
}

export function decodeJwtPayload(token: string): AccessTokenPayload {
  const [, payload] = token.split(".");
  const normalized = payload.replace(/-/g, "+").replace(/_/g, "/");
  return JSON.parse(atob(normalized));
}
