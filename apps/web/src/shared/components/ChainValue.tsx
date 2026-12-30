import { useState } from "react";
import { Check, Copy, ExternalLink } from "lucide-react";
import { copy } from "../copy";

export type ChainNetwork = "mainnet" | "testnet";

export function defaultNetwork(): ChainNetwork {
  return import.meta.env.VITE_BSC_NETWORK === "testnet" ? "testnet" : "mainnet";
}

export function bscScanUrl(kind: "tx" | "address" | "block", value: string, network: ChainNetwork): string {
  const host = network === "testnet" ? "testnet.bscscan.com" : "bscscan.com";
  return `https://${host}/${kind}/${value}`;
}

/** Hash o wallet en monoespaciada con botones "Copiar" y "Ver en BscScan" (docs/decisiones-2026-12.md §5). */
export function ChainValue({ kind, value, network = defaultNetwork() }: { kind: "tx" | "address" | "block"; value: string; network?: ChainNetwork }) {
  const [copied, setCopied] = useState(false);

  async function handleCopy() {
    await navigator.clipboard.writeText(value);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  return (
    <span className="flex max-w-full flex-wrap items-center gap-2">
      <span className="min-w-0 max-w-full break-all font-mono text-xs text-text-primary">{value}</span>
      <button
        type="button" onClick={handleCopy} aria-label={copy.chain.copy}
        className="inline-flex items-center gap-1 rounded-md border border-white/[0.08] px-2 py-1 text-xs text-text-secondary transition-colors hover:text-text-primary"
      >
        {copied ? <Check className="h-3 w-3 text-success" aria-hidden="true" /> : <Copy className="h-3 w-3" aria-hidden="true" />}
        {copied ? copy.chain.copied : copy.chain.copy}
      </button>
      <a
        href={bscScanUrl(kind, value, network)} target="_blank" rel="noopener noreferrer"
        className="inline-flex items-center gap-1 text-xs text-brand-primary hover:underline"
      >
        <ExternalLink className="h-3 w-3" aria-hidden="true" />
        {copy.chain.viewOnBscScan}
      </a>
    </span>
  );
}
