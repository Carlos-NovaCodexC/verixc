import { Home, Receipt, Scale, Search } from "lucide-react";
import { Link, useLocation } from "react-router-dom";
import { copy } from "../../shared/copy";
import { cn } from "../../shared/lib/utils";


/** Barra inferior tipo app: solo móvil, respeta la zona segura del iPhone. */
export function PublicBottomNav() {
  const { pathname } = useLocation();
  const items = [
    { to: "/participar", label: copy.publicNav.home, icon: Home, match: (p: string) => p.startsWith("/participar") || p === "/" },
    { to: "/mis-ordenes", label: copy.publicNav.myOrders, icon: Receipt, match: (p: string) => p.startsWith("/mis-ordenes") || p.startsWith("/ordenes") },
    { to: "/consultar", label: copy.publicNav.consult, icon: Search, match: (p: string) => p.startsWith("/consultar") },
    { to: "/reglas", label: copy.publicNav.rules, icon: Scale, match: (p: string) => p.startsWith("/reglas") },
  ];

  return (
    <nav
      aria-label={copy.publicNav.ariaLabel}
      className="fixed inset-x-0 bottom-0 z-40 flex border-t border-white/[0.08] bg-[#0E1526] pb-[env(safe-area-inset-bottom)] md:hidden"
    >
      {items.map(({ to, label, icon: Icon, match }) => {
        const active = match(pathname);
        return (
          <Link
            key={to}
            to={to}
            aria-current={active ? "page" : undefined}
            className={cn(
              "flex h-16 flex-1 flex-col items-center justify-center gap-1 text-[11px] font-semibold transition-colors",
              active ? "text-text-primary" : "text-slate-400 hover:text-text-primary",
            )}
          >
            <span aria-hidden="true" className={cn("h-1 w-5 rounded-sm", active ? "bg-brand-gradient" : "bg-transparent")} />
            <Icon className="h-5 w-5" aria-hidden="true" />
            {label}
          </Link>
        );
      })}
    </nav>
  );
}
