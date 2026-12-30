import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiFetch } from "../../shared/api/http-client";
import { copy } from "../../shared/copy";
import { AppShell } from "../../shared/components/AppShell";
import { Button } from "../../shared/components/ui/button";
import { Card, CardContent } from "../../shared/components/ui/card";
import { OrphanTransfersSection } from "./OrphanTransfersSection";
import { WatcherPausedBanner } from "./WatcherPausedBanner";
import { Textarea } from "../../shared/components/ui/textarea";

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
        <div className="space-y-3">
          {rows?.map((row) => (
            <Card key={row.orderId}>
              <CardContent className="pt-6">
                <p className="text-text-primary">
                  {row.publicName} — {row.totalValue.toFixed(2)} {row.currency} — {copy.orders.statusNames[row.status]}
                </p>
                <p className="text-xs text-text-secondary">
                  hash: <span className="font-mono">{row.paymentTxHash ?? "—"}</span> · recibido: {row.paymentAmountReceived ?? "—"}
                </p>
                <Textarea
                  value={noteDrafts[row.orderId] ?? ""}
                  onChange={(e) => setNoteDrafts((current) => ({ ...current, [row.orderId]: e.target.value }))}
                  placeholder={copy.payments.reviewNotePlaceholder}
                  className="mt-2"
                />
                <div className="mt-2 flex gap-2">
                  <Button size="sm" onClick={() => handleApprove(row.orderId)}>
                    {copy.payments.approveButton}
                  </Button>
                  <Button variant="secondary" size="sm" onClick={() => handleReject(row.orderId)}>
                    {copy.payments.rejectButton}
                  </Button>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      </section>
    );
  }

  return (
    <AppShell>
      <h1 className="mb-6 text-xl font-bold text-text-primary">{copy.payments.reviewTitle}</h1>
      {renderSection(copy.payments.requiresReviewSection, queueQuery.data?.requiresReview)}
      {renderSection(copy.payments.recentlyRejectedSection, queueQuery.data?.recentlyRejected)}
      {renderSection(copy.payments.stalePendingSection, queueQuery.data?.stalePendingVerification)}
      <WatcherPausedBanner />
      <OrphanTransfersSection />
    </AppShell>
  );
}
