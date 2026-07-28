import { PropsWithChildren } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../../features/auth/hooks/AuthContext";
import { apiFetch } from "../api/http-client";

export function AppShell({ children }: PropsWithChildren) {
  const { role, clearSession } = useAuth();

  async function handleLogout() {
    await apiFetch("/auth/logout", { method: "POST" }).catch(() => undefined);
    clearSession();
  }

  return (
    <div className="min-h-screen bg-surface">
      <nav className="flex items-center justify-between border-b border-white/10 px-6 py-4">
        <Link to="/" className="bg-brand-gradient bg-clip-text text-lg font-bold text-transparent">
          VERIXC
        </Link>
        <div className="flex items-center gap-4">
          {role === "SUPER_ADMIN" && (
            <Link to="/users" className="text-sm text-text-secondary hover:text-text-primary">
              Usuarios
            </Link>
          )}
          <button onClick={handleLogout} className="text-sm text-text-secondary hover:text-text-primary">
            Cerrar sesión
          </button>
        </div>
      </nav>
      <div className="p-6">{children}</div>
    </div>
  );
}
