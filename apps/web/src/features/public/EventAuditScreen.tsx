import { FormEvent, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useParams } from "react-router-dom";
import { API_URL, apiFetch } from "../../shared/api/http-client";
import { Badge } from "../../shared/components/ui/badge";
import { Button } from "../../shared/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "../../shared/components/ui/card";
import { Label } from "../../shared/components/ui/label";
import { copy } from "../../shared/copy";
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
  wallets: { address: string; label: string | null; isActive: boolean; createdAt: string; deactivatedAt: string | null }[];
  draw: {
    method: "BLOCKCHAIN" | "LOTTERY"; status: string; winningNumber: string | null; blockNumber: string | null;
    blockHash: string | null; sha256Hash: string | null; formulaDescription: string;
    lotteryName: string | null; officialUrl: string | null; screenshotUrl: string | null;
  } | null;
  attemptHistory: { action: string; createdAt: string; detail: Record<string, unknown> }[];
  winner: {
    publicName: string; numbers: number[]; quantity: number;
    prizeDelivery: { destinationWallet: string; deliveryTxHash: string; deliveredAt: string } | null;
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
      <h1 className="mb-2 text-xl font-bold text-text-primary">{copy.publicAudit.title}</h1>
      <p className="mb-6 text-text-secondary">{data.campaignName} — {data.eventName}</p>

      {data.pdfReportStatus === "pendiente_cierre_ventas" && (
        <p className="mb-4 text-sm text-text-secondary">{copy.publicAudit.pendingCutoffNote}</p>
      )}
      <p className="mb-4 text-sm text-text-secondary">
        {data.pdfReportStatus === "disponible" && data.pdfReport
          ? copy.publicAudit.officialParticipantsLabel(data.pdfReport.participantCount)
          : copy.publicAudit.liveParticipantsLabel(data.liveApprovedParticipantCount)}
      </p>

      {data.pdfReport && (
        <Card className="mb-6">
          <CardContent className="space-y-1 pt-6 text-sm">
            <a href={`${API_URL}${data.pdfReport.pdfUrl}`} className="text-brand-primary" target="_blank" rel="noreferrer">
              {copy.publicAudit.downloadPdfButton}
            </a>
            <p className="text-xs text-text-secondary">
              {copy.publicAudit.pdfHashLabel}: <span className="font-mono text-text-primary">{data.pdfReport.pdfSha256}</span>
            </p>
          </CardContent>
        </Card>
      )}

      <h2 className="mb-2 text-sm font-semibold text-text-secondary">{copy.publicAudit.walletsTitle}</h2>
      <ul className="mb-6 space-y-1">
        {data.wallets.map((w) => (
          <li key={w.address} className="flex items-center gap-2 font-mono text-xs text-text-secondary">
            {w.address}
            {w.isActive && <Badge variant="success">{copy.publicAudit.walletActiveBadge}</Badge>}
          </li>
        ))}
      </ul>

      {data.draw && (
        <Card className="mb-6">
          <CardContent className="space-y-1 pt-6 text-sm text-text-secondary">
            <p>{copy.publicAudit.formulaLabel}: <span className="font-mono">{data.draw.formulaDescription}</span></p>
            {data.draw.blockNumber && (
              <p>
                {copy.publicAudit.blockLabel}: <span className="font-mono">{data.draw.blockNumber}</span>{" "}
                (<span className="font-mono">{data.draw.blockHash}</span>)
              </p>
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
            <CardTitle className="text-sm">{copy.publicAudit.winnerTitle}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-1 pt-0">
            <p className="text-sm text-text-primary"><span>{data.winner.publicName}</span> — {data.winner.numbers.join(", ")}</p>
            <p className="text-xs text-text-secondary">
              {data.winner.prizeDelivery
                ? copy.publicAudit.deliveredSummary(data.winner.prizeDelivery.destinationWallet, data.winner.prizeDelivery.deliveryTxHash)
                : copy.publicAudit.deliveryPendingNote}
            </p>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="text-sm">{copy.publicAudit.verifyTitle}</CardTitle>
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
    </PublicShell>
  );
}
