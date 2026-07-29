import { PropsWithChildren } from "react";
import { Link } from "react-router-dom";
import { copy } from "../../shared/copy";

export function PublicShell({ children }: PropsWithChildren) {
  return (
    <div className="min-h-screen bg-surface">
      <nav className="border-b border-white/10 px-6 py-4">
        <Link to="/participar" className="bg-brand-gradient bg-clip-text text-lg font-bold text-transparent">
          {copy.common.brand}
        </Link>
      </nav>
      <div className="p-6">{children}</div>
    </div>
  );
}
