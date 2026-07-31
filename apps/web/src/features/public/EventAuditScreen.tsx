import { FormEvent, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useParams } from "react-router-dom";
import { apiFetch } from "../../shared/api/http-client";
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
        <div className="mb-6 rounded bg-surface-secondary p-3 text-sm">
          <a href={data.pdfReport.pdfUrl} className="text-brand-primary" target="_blank" rel="noreferrer">
            {copy.publicAudit.downloadPdfButton}
          </a>
          <p className="mt-1 text-xs text-text-secondary">{copy.publicAudit.pdfHashLabel}: <span>{data.pdfReport.pdfSha256}</span></p>
        </div>
      )}

      <h2 className="mb-2 text-sm font-semibold text-text-secondary">{copy.publicAudit.walletsTitle}</h2>
      <ul className="mb-6 space-y-1">
        {data.wallets.map((w) => (
          <li key={w.address} className="text-xs text-text-secondary">
            {w.address}{w.isActive && <span> — {copy.publicAudit.walletActiveBadge}</span>}
          </li>
        ))}
      </ul>

      {data.draw && (
        <div className="mb-6 space-y-1 text-sm text-text-secondary">
          <p>{copy.publicAudit.formulaLabel}: {data.draw.formulaDescription}</p>
          {data.draw.blockNumber && <p>{copy.publicAudit.blockLabel}: {data.draw.blockNumber} ({data.draw.blockHash})</p>}
          {data.draw.winningNumber && <p>{copy.publicAudit.resultLabel}: {data.draw.winningNumber}</p>}
        </div>
      )}

      {data.attemptHistory.length > 0 && (
        <div className="mb-6">
          <h2 className="mb-2 text-sm font-semibold text-text-secondary">{copy.publicAudit.attemptHistoryTitle}</h2>
          <ul className="space-y-1">
            {data.attemptHistory.map((entry, index) => (
              <li key={index} className="text-xs text-text-secondary">{entry.action} — {new Date(entry.createdAt).toLocaleString()}</li>
            ))}
          </ul>
        </div>
      )}

      {data.winner && (
        <div className="mb-6">
          <h2 className="mb-2 text-sm font-semibold text-text-secondary">{copy.publicAudit.winnerTitle}</h2>
          <p className="text-sm text-text-primary"><span>{data.winner.publicName}</span> — {data.winner.numbers.join(", ")}</p>
          <p className="text-xs text-text-secondary">
            {data.winner.prizeDelivery
              ? copy.publicAudit.deliveredSummary(data.winner.prizeDelivery.destinationWallet, data.winner.prizeDelivery.deliveryTxHash)
              : copy.publicAudit.deliveryPendingNote}
          </p>
        </div>
      )}

      <h2 className="mb-2 text-sm font-semibold text-text-secondary">{copy.publicAudit.verifyTitle}</h2>
      <form onSubmit={handleVerify} className="space-y-2">
        <label className="block text-xs text-text-secondary" htmlFor="verifyFile">{copy.publicAudit.verifyFileLabel}</label>
        <input
          id="verifyFile" type="file" accept="application/pdf"
          onChange={(e) => setVerifyFile(e.target.files?.[0] ?? null)}
          className="text-sm text-text-secondary"
        />
        <button type="submit" className="rounded bg-brand-gradient px-4 py-2 text-sm font-semibold text-white">
          {copy.publicAudit.verifyButton}
        </button>
      </form>
      {verifyMutation.data && (
        <p className="mt-2 text-sm text-text-primary">
          {verifyMutation.data.authentic ? copy.publicAudit.verifyAuthenticResult : copy.publicAudit.verifyNotAuthenticResult}
        </p>
      )}
    </PublicShell>
  );
}
