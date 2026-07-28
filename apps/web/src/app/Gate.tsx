import { PropsWithChildren } from "react";
import { Navigate, useLocation } from "react-router-dom";
import { useAuth } from "../features/auth/hooks/AuthContext";
import { copy } from "../shared/copy";
import { resolveRedirect } from "./resolve-redirect";

export function Gate({ children }: PropsWithChildren) {
  const { status } = useAuth();
  const location = useLocation();

  if (status === "LOADING") {
    return <p className="p-8 text-text-secondary">{copy.common.loading}</p>;
  }

  const redirectTo = resolveRedirect(status, location.pathname);
  if (redirectTo) {
    return <Navigate to={redirectTo} replace />;
  }

  return <>{children}</>;
}
