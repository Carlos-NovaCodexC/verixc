import { FormEvent, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Blocks, FileCheck2, FileDown, ShieldCheck, Trophy, Wallet } from "lucide-react";
import { useParams } from "react-router-dom";
import { API_URL, apiFetch } from "../../shared/api/http-client";
import { Badge } from "../../shared/components/ui/badge";
import { Button } from "../../shared/components/ui/button";
import { ChainValue } from "../../shared/components/ChainValue";
import { Card, CardContent, CardHeader, CardTitle } from "../../shared/components/ui/card";
import { Label } from "../../shared/components/ui/label";
import { copy } from "../../shared/copy";
import { formatPostponementDate } from "../postponement/postponements";
import { PublicShell } from "./PublicShell";

interface PublicAuditEventData {
  eventId: string;
  campaignId: string;
  campaignName: string;
  eventName: string;
  eventDate: string;
  selectionMethod: "BLOCKCHAIN" | "LOTTERY";
  liveApprovedParticipantCount: number;
  pdfReportStatus: "pendiente_cierre_ventas" | "disponible";
  pdfReport: { pdfUrl: string; pdfSha256: string; generatedAt: string; participantCount: number } | null;
  postponements?: { previousDate: string; newDate: string; reason: string; postponedAt: string }[];
  wallets: { address: string; label: string | null; isActive: boolean; createdAt: string; deactivatedAt: string | null }[];
  draw: {
    method: "BLOCKCHAIN" | "LOTTERY"; status: string; winningNumber: string | null; blockNumber: string | null;
    blockHash: string | null; sha256Hash: string | null; formulaDescription: string;
    lotteryName: string | null; officialUrl: string | null; screenshotUrl: string | null;
    crossCheckWarning?: string | null;
  } | null;
  attemptHistory: { action: string; createdAt: string; detail: Record<string, unknown> }[];
  winner: {
    publicName: string; numbers: number[]; quantity: number;
    prizeDelivery: {
      destinationWallet: string; deliveryTxHash: string; deliveredAt: string;
      verifiedOnChain?: boolean; verifiedBlockNumber?: string | null; verifiedAmount?: string | null;
    } | null;
  } | null;
}

interface VerifyPdfResult {
  authentic: boolean;
}

export function EventAuditScreen() {
  const { eventId } = useParams<{ campaignId: string; eventId: string }>();
  const [verifyFile, setVerifyFile] = useState<File | null>(null);

  const auditQuery = useQuery({
    queryKey: ["public", "audit", "events", eventId],
    queryFn: () => apiFetch<PublicAuditEventData>(`/public/audit/events/${eventId}`),
  });

  const verifyMutation = useMutation({
    mutationFn: async () => {
      const formData = new FormData();
      formData.append("file", verifyFile!);
      return apiFetch<VerifyPdfResult>("/public/audit/verify-pdf", { method: "POST", body: formData });
    },
  });

  function handleVerify(event: FormEvent) {
    event.preventDefault();
    if (!verifyFile) return;
    verifyMutation.mutate();
  }

  if (!auditQuery.data) {
    return (
      <PublicShell>
        <p className="text-text-secondary">{copy.common.loading}</p>
      </PublicShell>
    );
  }

  const data = auditQuery.data;

  return (
    <PublicShell>
      <div className="min-w-0 [overflow-wrap:anywhere]">
      <div className="mb-2 flex items-center gap-2">
        <ShieldCheck className="h-5 w-5 text-brand-primary" aria-hidden="true" />
        <h1 className="text-xl font-bold text-text-primary">{copy.publicAudit.title}</h1>
      </div>
      <p className="mb-6 text-text-secondary">{data.campaignName} — {data.eventName}</p>

      {data.pdfReportStatus === "pendiente_cierre_ventas" && (
        <p className="mb-4 text-sm text-text-secondary">{copy.publicAudit.pendingCutoffNote}</p>
      )}
      <p className="mb-4 text-sm text-text-secondary">
        {data.pdfReportStatus === "disponible" && data.pdfReport
          ? copy.publicAudit.officialParticipantsLabel(data.pdfReport.participantCount)
          : copy.publicAudit.liveParticipantsLabel(data.liveApprovedParticipantCount)}
      </p>

      {data.postponements && data.postponements.length > 0 && (
        <section className="mb-6" aria-label={copy.postponement.auditTitle}>
          <h2 className="mb-2 text-sm font-semibold text-warning">{copy.postponement.auditTitle}</h2>
          <ul className="space-y-2 text-sm">
            {data.postponements.map((p) => (
              <li key={p.postponedAt} className="rounded-xl border border-warning/30 bg-warning/5 p-3">
                <p className="text-text-primary">{copy.postponement.noticeDates(formatPostponementDate(p.previousDate), formatPostponementDate(p.newDate))}</p>
                <p className="text-text-secondary">{copy.postponement.reasonLabel}: {p.reason}</p>
                <p className="text-xs text-text-secondary">{copy.postponement.registeredAt(formatPostponementDate(p.postponedAt))}</p>
              </li>
            ))}
          </ul>
        </section>
      )}

      {data.pdfReport && (
        <Card className="mb-6">
          <CardContent className="space-y-1 pt-6 text-sm">
            <a href={`${API_URL}${data.pdfReport.pdfUrl}`} className="flex items-center gap-2 text-brand-primary" target="_blank" rel="noreferrer">
              <FileDown className="h-4 w-4" aria-hidden="true" />
              {copy.publicAudit.downloadPdfButton}
            </a>
            <p className="text-xs text-text-secondary">
              {copy.publicAudit.pdfHashLabel}: <span className="break-all font-mono text-text-primary">{data.pdfReport.pdfSha256}</span>
            </p>
          </CardContent>
        </Card>
      )}

      <h2 className="mb-2 flex items-center gap-2 text-sm font-semibold text-text-secondary">
        <Wallet className="h-4 w-4" aria-hidden="true" /> {copy.publicAudit.walletsTitle}
      </h2>
      <ul className="mb-6 space-y-1">
        {data.wallets.map((w) => (
          <li key={w.address} className="flex min-w-0 items-center gap-2 break-all font-mono text-xs text-text-secondary">
            {w.address}
            {w.isActive && <Badge variant="success">{copy.publicAudit.walletActiveBadge}</Badge>}
          </li>
        ))}
      </ul>

      {data.draw && (
        <Card className="mb-6">
          <CardContent className="space-y-1 pt-6 text-sm text-text-secondary [overflow-wrap:anywhere]">
            <p className="flex items-start gap-2">
              <Blocks className="mt-0.5 h-4 w-4 shrink-0 text-brand-primary" aria-hidden="true" />
              <span>{copy.publicAudit.formulaLabel}: <span className="font-mono">{data.draw.formulaDescription}</span></span>
            </p>
            {data.draw.blockNumber && (
              <div className="min-w-0 space-y-1">
                <p>{copy.publicAudit.blockLabel}: <span className="font-mono">{data.draw.blockNumber}</span></p>
                {data.draw.blockHash && <ChainValue kind="block" value={data.draw.blockHash} />}
              </div>
            )}
            {data.draw.crossCheckWarning && (
              <p role="alert" className="rounded-lg border border-warning/40 bg-warning/10 p-3 text-warning">{data.draw.crossCheckWarning}</p>
            )}
            {data.draw.winningNumber && (
              <p>{copy.publicAudit.resultLabel}: <span className="font-mono text-base text-text-primary">{data.draw.winningNumber}</span></p>
            )}
          </CardContent>
        </Card>
      )}

      {data.attemptHistory.length > 0 && (
        <div className="mb-6">
          <h2 className="mb-2 text-sm font-semibold text-text-secondary">{copy.publicAudit.attemptHistoryTitle}</h2>
          <ul className="space-y-1">
            {data.attemptHistory.map((entry, index) => (
              <li key={index} className="flex items-center gap-2 text-xs text-text-secondary">
                <Badge variant="neutral">{entry.action}</Badge>
                {new Date(entry.createdAt).toLocaleString()}
              </li>
            ))}
          </ul>
        </div>
      )}

      {data.winner && (
        <Card className="mb-6">
          <CardHeader>
            <div className="flex items-center gap-2">
              <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-brand-premium/15 text-brand-premium">
                <Trophy className="h-4 w-4" aria-hidden="true" />
              </div>
              <CardTitle className="text-sm">{copy.publicAudit.winnerTitle}</CardTitle>
            </div>
          </CardHeader>
          <CardContent className="space-y-1 pt-0">
            <p className="text-sm text-text-primary"><span>{data.winner.publicName}</span> — {data.winner.numbers.join(", ")}</p>
            {data.winner.prizeDelivery ? (
              <div className="space-y-2 pt-2 text-xs text-text-secondary">
                {data.winner.prizeDelivery.verifiedOnChain ? (
                  <Badge variant="success" className="gap-1">
                    <ShieldCheck className="h-3 w-3" aria-hidden="true" />
                    {copy.chain.verifiedSeal}
                    {data.winner.prizeDelivery.verifiedBlockNumber && ` · #${data.winner.prizeDelivery.verifiedBlockNumber}`}
                  </Badge>
                ) : (
                  <p>{copy.chain.notVerifiedNote}</p>
                )}
                <div><span className="mr-2">{copy.publicAudit.deliveredWalletLabel}</span><ChainValue kind="address" value={data.winner.prizeDelivery.destinationWallet} /></div>
                <div><span className="mr-2">{copy.publicAudit.deliveredTxLabel}</span><ChainValue kind="tx" value={data.winner.prizeDelivery.deliveryTxHash} /></div>
              </div>
            ) : (
              <p className="text-xs text-text-secondary">{copy.publicAudit.deliveryPendingNote}</p>
            )}
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <div className="flex items-center gap-2">
            <FileCheck2 className="h-4 w-4 text-brand-primary" aria-hidden="true" />
            <CardTitle className="text-sm">{copy.publicAudit.verifyTitle}</CardTitle>
          </div>
        </CardHeader>
        <CardContent className="pt-0">
          <form onSubmit={handleVerify} className="space-y-2">
            <Label htmlFor="verifyFile" className="text-xs">{copy.publicAudit.verifyFileLabel}</Label>
            <input
              id="verifyFile" type="file" accept="application/pdf"
              onChange={(e) => setVerifyFile(e.target.files?.[0] ?? null)}
              className="block text-sm text-text-secondary"
            />
            <Button type="submit" size="sm">
              {copy.publicAudit.verifyButton}
            </Button>
          </form>
          {verifyMutation.data && (
            <p className="mt-2 text-sm text-text-primary">
              {verifyMutation.data.authentic ? copy.publicAudit.verifyAuthenticResult : copy.publicAudit.verifyNotAuthenticResult}
            </p>
          )}
        </CardContent>
      </Card>
      </div>
    </PublicShell>
  );
}
