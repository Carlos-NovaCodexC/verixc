import { createContext, PropsWithChildren, useContext, useEffect, useState } from "react";
import { apiFetch, setAccessToken as setHttpClientAccessToken } from "../../../shared/api/http-client";
import { AccessTokenPayload, decodeJwtPayload } from "./decode-jwt-payload";

export type AuthStatus =
  | "LOADING"
  | "UNAUTHENTICATED"
  | "CHANGE_PASSWORD_REQUIRED"
  | "TOTP_ENROLLMENT_REQUIRED"
  | "TOTP_VERIFICATION_REQUIRED"
  | "AUTHENTICATED";

interface AuthContextValue {
  status: AuthStatus;
  pendingAuthToken: string | null;
  role: AccessTokenPayload["role"] | null;
  setPendingAuth: (token: string, nextStatus: AuthStatus) => void;
  setAuthenticated: (accessToken: string) => void;
  clearSession: () => void;
}

export const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: PropsWithChildren) {
  const [status, setStatus] = useState<AuthStatus>("LOADING");
  const [pendingAuthToken, setPendingAuthToken] = useState<string | null>(null);
  const [role, setRole] = useState<AccessTokenPayload["role"] | null>(null);

  useEffect(() => {
    apiFetch<{ accessToken: string }>("/auth/refresh", { method: "POST" })
      .then(({ accessToken }) => {
        setHttpClientAccessToken(accessToken);
        setRole(decodeJwtPayload(accessToken).role);
        setStatus("AUTHENTICATED");
      })
      .catch(() => setStatus("UNAUTHENTICATED"));
  }, []);

  const setPendingAuth = (token: string, nextStatus: AuthStatus) => {
    setPendingAuthToken(token);
    setStatus(nextStatus);
  };

  const setAuthenticated = (accessToken: string) => {
    setHttpClientAccessToken(accessToken);
    setRole(decodeJwtPayload(accessToken).role);
    setPendingAuthToken(null);
    setStatus("AUTHENTICATED");
  };

  const clearSession = () => {
    setHttpClientAccessToken(null);
    setPendingAuthToken(null);
    setRole(null);
    setStatus("UNAUTHENTICATED");
  };

  return (
    <AuthContext.Provider value={{ status, pendingAuthToken, role, setPendingAuth, setAuthenticated, clearSession }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth debe usarse dentro de AuthProvider");
  return ctx;
}
