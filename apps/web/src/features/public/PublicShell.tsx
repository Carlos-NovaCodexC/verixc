import { PropsWithChildren } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link, useLocation } from "react-router-dom";
import { cn } from "../../shared/lib/utils";
import { apiFetch } from "../../shared/api/http-client";
import { Button } from "../../shared/components/ui/button";
import { copy } from "../../shared/copy";
import { LanguageSelector } from "../../shared/i18n/LanguageSelector";
import { InstallPrompt } from "../../shared/pwa/InstallPrompt";
import { PublicBottomNav } from "./PublicBottomNav";

interface ActiveSupportChannel {
  type: "WHATSAPP" | "TELEGRAM";
  handle: string;
  link: string;
}

export function PublicShell({ children }: PropsWithChildren) {
  const { pathname } = useLocation();
  const desktopLinks = [
    { to: "/participar", label: copy.publicNav.home },
    { to: "/mis-ordenes", label: copy.publicNav.myOrders },
    { to: "/consultar", label: copy.publicNav.consult },
    { to: "/reglas", label: copy.publicNav.rules },
  ];
  const supportChannelsQuery = useQuery({
    queryKey: ["public", "support-channel"],
    queryFn: () => apiFetch<ActiveSupportChannel[]>("/public/support-channel"),
  });

  return (
    <div className="min-h-screen bg-surface">
      <nav aria-label={copy.publicNav.desktopAriaLabel} className="border-b border-white/[0.08] px-6 py-4">
        <div className="mx-auto flex max-w-5xl items-center justify-between">
          <Link to="/participar" className="flex items-center gap-2">
            <img src="/pwa-192x192.png" alt="" className="h-8 w-8 rounded-lg" />
            <span className="bg-brand-gradient bg-clip-text text-lg font-bold text-transparent">{copy.common.brand}</span>
          </Link>
          <ul className="hidden items-center gap-6 md:flex">
            {desktopLinks.map(({ to, label }) => (
              <li key={to}>
                <Link to={to} className={cn("text-sm transition-colors hover:text-text-primary", pathname.startsWith(to) ? "font-semibold text-text-primary" : "text-text-secondary")}>
                  {label}
                </Link>
              </li>
            ))}
          </ul>
          <LanguageSelector />
        </div>
      </nav>
      <div className="mx-auto w-full max-w-5xl p-6 [&>*]:mx-auto pb-[calc(6rem+env(safe-area-inset-bottom))] md:pb-6"><InstallPrompt />
        {children}
      </div>
      {supportChannelsQuery.data && supportChannelsQuery.data.length > 0 && (
        <div className="fixed bottom-[calc(5rem+env(safe-area-inset-bottom))] right-4 flex md:bottom-4 flex-col items-end gap-2">
          {supportChannelsQuery.data.map((channel) => (
            <Button key={channel.type} asChild className="rounded-full shadow-lg">
              <a href={channel.link} target="_blank" rel="noreferrer">
                {copy.public.contactSupportButtonByType[channel.type]}
              </a>
            </Button>
          ))}
        </div>
      )}
      <PublicBottomNav />
    </div>
  );
}
