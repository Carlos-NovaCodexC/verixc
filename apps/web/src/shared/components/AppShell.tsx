import { PropsWithChildren } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../../features/auth/hooks/AuthContext";
import { apiFetch } from "../api/http-client";
import { copy } from "../copy";

export function AppShell({ children }: PropsWithChildren) {
  const { role, clearSession } = useAuth();

  async function handleLogout() {
    await apiFetch("/auth/logout", { method: "POST" }).catch(() => undefined);
    clearSession();
  }

  return (
    <div className="min-h-screen bg-surface">
      <nav className="flex items-center justify-between border-b border-white/10 px-6 py-4">
        <Link to="/admin" className="bg-brand-gradient bg-clip-text text-lg font-bold text-transparent">
          {copy.common.brand}
        </Link>
        <div className="flex items-center gap-4">
          {role === "SUPER_ADMIN" && (
            <>
              <Link to="/campaigns" className="text-sm text-text-secondary hover:text-text-primary">
                {copy.shell.campaignsLink}
              </Link>
              <Link to="/users" className="text-sm text-text-secondary hover:text-text-primary">
                {copy.shell.usersLink}
              </Link>
              <Link to="/support-channels" className="text-sm text-text-secondary hover:text-text-primary">
                {copy.shell.supportChannelsLink}
              </Link>
            </>
          )}
          {(role === "SUPER_ADMIN" || role === "OPERATOR") && (
            <Link to="/pagos/revision" className="text-sm text-text-secondary hover:text-text-primary">
              {copy.shell.paymentsReviewLink}
            </Link>
          )}
          <button onClick={handleLogout} className="text-sm text-text-secondary hover:text-text-primary">
            {copy.shell.logout}
          </button>
        </div>
      </nav>
      <div className="p-6">{children}</div>
    </div>
  );
}
