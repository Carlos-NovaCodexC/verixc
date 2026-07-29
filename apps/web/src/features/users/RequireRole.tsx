import { PropsWithChildren } from "react";
import { Navigate } from "react-router-dom";
import { useAuth } from "../auth/hooks/AuthContext";

type Role = "SUPER_ADMIN" | "OPERATOR";

export function RequireRole({ role, children }: PropsWithChildren<{ role: Role | Role[] }>) {
  const { role: currentRole } = useAuth();
  const allowedRoles = Array.isArray(role) ? role : [role];
  if (!currentRole || !allowedRoles.includes(currentRole)) return <Navigate to="/" replace />;
  return <>{children}</>;
}
