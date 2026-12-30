import { Home, Megaphone, MoreHorizontal, Wallet } from "lucide-react";
import { PropsWithChildren, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { useAuth } from "../../features/auth/hooks/AuthContext";
import { apiFetch } from "../api/http-client";
import { Button } from "./ui/button";
import { cn } from "../lib/utils";
import { copy } from "../copy";
import { LanguageSelector } from "../i18n/LanguageSelector";

function navLinkClassName(active: boolean) {
  return cn("text-sm transition-colors hover:text-text-primary", active ? "font-semibold text-brand-primary" : "text-text-secondary");
}

export function AppShell({ children }: PropsWithChildren) {
  const { role, clearSession } = useAuth();
  const location = useLocation();
  const [moreOpen, setMoreOpen] = useState(false);
  const isStaff = role === "SUPER_ADMIN" || role === "OPERATOR";
  const tabs = [
    { to: "/admin", label: copy.adminNav.home, icon: Home, show: true },
    { to: "/pagos/revision", label: copy.adminNav.payments, icon: Wallet, show: isStaff },
    { to: "/campaigns", label: copy.adminNav.campaigns, icon: Megaphone, show: role === "SUPER_ADMIN" },
  ].filter((t) => t.show);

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
        <div className="flex items-center gap-4"><LanguageSelector />
        <div className="hidden items-center gap-4 md:flex">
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
              <Link to="/auditoria-interna" className={navLinkClassName(location.pathname.startsWith("/auditoria-interna"))}>
                {copy.shell.auditLogLink}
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
        </div>
      </nav>
      <div className="p-6 pb-[calc(6rem+env(safe-area-inset-bottom))] md:pb-6">{children}</div>
      <nav
        aria-label={copy.adminNav.ariaLabel}
        className="fixed inset-x-0 bottom-0 z-40 flex h-[72px] items-stretch border-t border-white/[0.08] bg-[#0E1526] pb-[env(safe-area-inset-bottom)] box-content md:hidden"
      >
        {tabs.map(({ to, label, icon: Icon }) => {
          const active = to === "/admin" ? location.pathname === "/admin" : location.pathname.startsWith(to);
          return (
            <Link
              key={to}
              to={to}
              aria-label={copy.adminNav.goTo(label)}
              aria-current={active ? "page" : undefined}
              className={cn("flex flex-1 flex-col items-center justify-center gap-1 text-[11px] font-semibold", active ? "text-text-primary" : "text-slate-400")}
            >
              <span aria-hidden="true" className={cn("h-1 w-[22px] rounded-sm", active ? "bg-brand-gradient" : "bg-transparent")} />
              <Icon className="h-5 w-5" aria-hidden="true" />
              {label}
            </Link>
          );
        })}
        <button
          type="button"
          aria-haspopup="menu"
          aria-expanded={moreOpen}
          onClick={() => setMoreOpen((open) => !open)}
          className={cn("flex flex-1 flex-col items-center justify-center gap-1 text-[11px] font-semibold", moreOpen ? "text-text-primary" : "text-slate-400")}
        >
          <span aria-hidden="true" className={cn("h-1 w-[22px] rounded-sm", moreOpen ? "bg-brand-gradient" : "bg-transparent")} />
          <MoreHorizontal className="h-5 w-5" aria-hidden="true" />
          {copy.adminNav.more}
        </button>
        {moreOpen && (
          <div
            role="menu"
            className="absolute bottom-[calc(72px+env(safe-area-inset-bottom))] right-3 flex min-w-[200px] flex-col rounded-card border border-white/[0.08] bg-surface-secondary p-2 shadow-lg"
          >
            {role === "SUPER_ADMIN" && (
              <>
                <Link role="menuitem" to="/users" onClick={() => setMoreOpen(false)} className="rounded-lg px-3 py-3 text-sm text-text-primary">{copy.shell.usersLink}</Link>
                <Link role="menuitem" to="/support-channels" onClick={() => setMoreOpen(false)} className="rounded-lg px-3 py-3 text-sm text-text-primary">{copy.shell.supportChannelsLink}</Link>
                <Link role="menuitem" to="/auditoria-interna" onClick={() => setMoreOpen(false)} className="rounded-lg px-3 py-3 text-sm text-text-primary">{copy.shell.auditLogLink}</Link>
              </>
            )}
            <button role="menuitem" type="button" onClick={handleLogout} className="rounded-lg px-3 py-3 text-left text-sm text-text-primary">{copy.shell.logout}</button>
          </div>
        )}
      </nav>
    </div>
  );
}
