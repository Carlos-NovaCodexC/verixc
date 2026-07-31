import { Navigate } from "react-router-dom";
import { useAuth } from "../features/auth/hooks/AuthContext";
import { LandingScreen } from "../features/landing/LandingScreen";

export function RootScreen() {
  const { status } = useAuth();

  if (status === "AUTHENTICATED") {
    return <Navigate to="/admin" replace />;
  }

  return <LandingScreen />;
}
