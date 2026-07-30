import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiFetch } from "../../shared/api/http-client";
import { copy } from "../../shared/copy";
import { AppShell } from "../../shared/components/AppShell";

interface PaymentReviewRow {
  orderId: string;
  accessToken: string;
  publicName: string;
  eventId: string;
  totalValue: number;
  currency: "USDT_BEP20" | "USDC_BEP20";
  status: keyof typeof copy.orders.statusNames;
  paymentTxHash: string | null;
  paymentTokenContract: string | null;
  paymentAmountReceived: number | null;
  paymentSubmittedAt: string | null;
  staffReviewNote: string | null;
}

interface PaymentReviewQueue {
  requiresReview: PaymentReviewRow[];
  recentlyRejected: PaymentReviewRow[];
  stalePendingVerification: PaymentReviewRow[];
}

export function PaymentsReviewScreen() {
  const queryClient = useQueryClient();
  const [noteDrafts, setNoteDrafts] = useState<Record<string, string>>({});

  const queueQuery = useQuery({
    queryKey: ["payments", "review-queue"],
    queryFn: () => apiFetch<PaymentReviewQueue>("/payments/review-queue"),
  });

  const reviewMutation = useMutation({
    mutationFn: ({ orderId, decision, note }: { orderId: string; decision: "APROBADA" | "RECHAZADA"; note: string | null }) =>
      apiFetch(`/orders/${orderId}/payment-review`, { method: "PATCH", body: JSON.stringify({ decision, note }) }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["payments", "review-queue"] }),
  });

  function handleApprove(orderId: string) {
    reviewMutation.mutate({ orderId, decision: "APROBADA", note: noteDrafts[orderId]?.trim() || null });
  }

  function handleReject(orderId: string) {
    const note = noteDrafts[orderId]?.trim();
    if (!note) {
      window.alert(copy.payments.reviewNoteRequired);
      return;
    }
    reviewMutation.mutate({ orderId, decision: "RECHAZADA", note });
  }

  function renderSection(title: string, rows: PaymentReviewRow[] | undefined) {
    return (
      <section className="mb-6">
        <h2 className="mb-2 text-sm font-semibold text-text-secondary">{title}</h2>
        {rows && rows.length === 0 && <p className="text-sm text-text-secondary">{copy.payments.noPendingReviews}</p>}
        <ul className="space-y-2">
          {rows?.map((row) => (
            <li key={row.orderId} className="rounded bg-surface-secondary p-3">
              <p className="text-text-primary">
                {row.publicName} — {row.totalValue.toFixed(2)} {row.currency} — {copy.orders.statusNames[row.status]}
              </p>
              <p className="text-xs text-text-secondary">
                hash: {row.paymentTxHash ?? "—"} · recibido: {row.paymentAmountReceived ?? "—"}
              </p>
              <textarea
                value={noteDrafts[row.orderId] ?? ""}
                onChange={(e) => setNoteDrafts((current) => ({ ...current, [row.orderId]: e.target.value }))}
                placeholder={copy.payments.reviewNotePlaceholder}
                className="mt-2 w-full rounded border border-white/10 bg-surface px-3 py-2 text-sm text-text-primary"
              />
              <div className="mt-2 flex gap-2">
                <button
                  onClick={() => handleApprove(row.orderId)}
                  className="rounded bg-brand-gradient px-3 py-1 text-sm text-white"
                >
                  {copy.payments.approveButton}
                </button>
                <button
                  onClick={() => handleReject(row.orderId)}
                  className="rounded border border-white/10 px-3 py-1 text-sm text-danger"
                >
                  {copy.payments.rejectButton}
                </button>
              </div>
            </li>
          ))}
        </ul>
      </section>
    );
  }

  return (
    <AppShell>
      <h1 className="mb-6 text-xl font-bold text-text-primary">{copy.payments.reviewTitle}</h1>
      {renderSection(copy.payments.requiresReviewSection, queueQuery.data?.requiresReview)}
      {renderSection(copy.payments.recentlyRejectedSection, queueQuery.data?.recentlyRejected)}
      {renderSection(copy.payments.stalePendingSection, queueQuery.data?.stalePendingVerification)}
    </AppShell>
  );
}
