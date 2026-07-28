import { AuthStatus } from "../features/auth/hooks/AuthContext";

const GATE_PATHS: Record<"UNAUTHENTICATED" | "CHANGE_PASSWORD_REQUIRED" | "TOTP_ENROLLMENT_REQUIRED" | "TOTP_VERIFICATION_REQUIRED", string> = {
  UNAUTHENTICATED: "/login",
  CHANGE_PASSWORD_REQUIRED: "/change-password",
  TOTP_ENROLLMENT_REQUIRED: "/2fa/enroll",
  TOTP_VERIFICATION_REQUIRED: "/2fa/verify",
};

export function resolveRedirect(status: AuthStatus, pathname: string): string | null {
  if (status === "LOADING") return null;

  if (status === "AUTHENTICATED") {
    const isGatePath = (Object.values(GATE_PATHS) as string[]).includes(pathname);
    return isGatePath ? "/" : null;
  }

  const canonical = GATE_PATHS[status];
  return pathname === canonical ? null : canonical;
}
