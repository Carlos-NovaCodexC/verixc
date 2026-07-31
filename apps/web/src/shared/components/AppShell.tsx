import { PropsWithChildren } from "react";
import { Link, useLocation } from "react-router-dom";
import { useAuth } from "../../features/auth/hooks/AuthContext";
import { apiFetch } from "../api/http-client";
import { Button } from "./ui/button";
import { cn } from "../lib/utils";
import { copy } from "../copy";

function navLinkClassName(active: boolean) {
  return cn("text-sm transition-colors hover:text-text-primary", active ? "font-semibold text-brand-primary" : "text-text-secondary");
}

export function AppShell({ children }: PropsWithChildren) {
  const { role, clearSession } = useAuth();
  const location = useLocation();

  async function handleLogout() {
    await apiFetch("/auth/logout", { method: "POST" }).catch(() => undefined);
    clearSession();
  }

  return (
    <div className="min-h-screen bg-surface">
      <nav className="flex items-center justify-between border-b border-white/[0.08] px-6 py-4">
        <Link to="/admin" className="bg-brand-gradient bg-clip-text text-lg font-bold text-transparent">
          {copy.common.brand}
        </Link>
        <div className="flex items-center gap-4">
          {role === "SUPER_ADMIN" && (
            <>
              <Link to="/campaigns" className={navLinkClassName(location.pathname.startsWith("/campaigns"))}>
                {copy.shell.campaignsLink}
              </Link>
              <Link to="/users" className={navLinkClassName(location.pathname.startsWith("/users"))}>
                {copy.shell.usersLink}
              </Link>
              <Link to="/support-channels" className={navLinkClassName(location.pathname.startsWith("/support-channels"))}>
                {copy.shell.supportChannelsLink}
              </Link>
            </>
          )}
          {(role === "SUPER_ADMIN" || role === "OPERATOR") && (
            <Link to="/pagos/revision" className={navLinkClassName(location.pathname.startsWith("/pagos/revision"))}>
              {copy.shell.paymentsReviewLink}
            </Link>
          )}
          <Button variant="secondary" size="sm" onClick={handleLogout}>
            {copy.shell.logout}
          </Button>
        </div>
      </nav>
      <div className="p-6">{children}</div>
    </div>
  );
}
