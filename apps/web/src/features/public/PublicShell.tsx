import { PropsWithChildren } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { apiFetch } from "../../shared/api/http-client";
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
      <nav className="border-b border-white/10 px-6 py-4">
        <Link to="/participar" className="bg-brand-gradient bg-clip-text text-lg font-bold text-transparent">
          {copy.common.brand}
        </Link>
      </nav>
      <div className="p-6">{children}</div>
      {supportChannelQuery.data && (
        <a
          href={supportChannelQuery.data.link}
          target="_blank"
          rel="noreferrer"
          className="fixed bottom-4 right-4 rounded-full bg-brand-gradient px-4 py-2 text-sm font-semibold text-white shadow-lg"
        >
          {copy.public.contactSupportButton}
        </a>
      )}
    </div>
  );
}
