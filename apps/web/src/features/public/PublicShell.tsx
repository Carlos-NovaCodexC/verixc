import { PropsWithChildren } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { apiFetch } from "../../shared/api/http-client";
import { Button } from "../../shared/components/ui/button";
import { copy } from "../../shared/copy";
import { PublicBottomNav } from "./PublicBottomNav";

interface ActiveSupportChannel {
  type: "WHATSAPP" | "TELEGRAM";
  handle: string;
  link: string;
}

export function PublicShell({ children }: PropsWithChildren) {
  const supportChannelsQuery = useQuery({
    queryKey: ["public", "support-channel"],
    queryFn: () => apiFetch<ActiveSupportChannel[]>("/public/support-channel"),
  });

  return (
    <div className="min-h-screen bg-surface">
      <nav className="border-b border-white/[0.08] px-6 py-4">
        <Link to="/participar" className="flex items-center gap-2">
          <img src="/pwa-192x192.png" alt="" className="h-8 w-8 rounded-lg" />
          <span className="bg-brand-gradient bg-clip-text text-lg font-bold text-transparent">{copy.common.brand}</span>
        </Link>
      </nav>
      <div className="p-6 pb-[calc(6rem+env(safe-area-inset-bottom))] md:pb-6">{children}</div>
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
