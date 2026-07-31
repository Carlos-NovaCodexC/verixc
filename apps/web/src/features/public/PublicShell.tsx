import { PropsWithChildren } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { apiFetch } from "../../shared/api/http-client";
import { Button } from "../../shared/components/ui/button";
import { copy } from "../../shared/copy";

interface ActiveSupportChannel {
  type: "WHATSAPP" | "TELEGRAM";
  handle: string;
  link: string;
}

export function PublicShell({ children }: PropsWithChildren) {
  const supportChannelQuery = useQuery({
    queryKey: ["public", "support-channel"],
    queryFn: () => apiFetch<ActiveSupportChannel | null>("/public/support-channel"),
  });

  return (
    <div className="min-h-screen bg-surface">
      <nav className="border-b border-white/[0.08] px-6 py-4">
        <Link to="/participar" className="bg-brand-gradient bg-clip-text text-lg font-bold text-transparent">
          {copy.common.brand}
        </Link>
      </nav>
      <div className="p-6">{children}</div>
      {supportChannelQuery.data && (
        <Button asChild className="fixed bottom-4 right-4 rounded-full shadow-lg">
          <a href={supportChannelQuery.data.link} target="_blank" rel="noreferrer">
            {copy.public.contactSupportButton}
          </a>
        </Button>
      )}
    </div>
  );
}
