import { PropsWithChildren } from "react";
import { Navigate } from "react-router-dom";
import { useAuth } from "../auth/hooks/AuthContext";

export function RequireRole({ role, children }: PropsWithChildren<{ role: "SUPER_ADMIN" | "OPERATOR" }>) {
  const { role: currentRole } = useAuth();
  if (currentRole !== role) return <Navigate to="/" replace />;
  return <>{children}</>;
}
