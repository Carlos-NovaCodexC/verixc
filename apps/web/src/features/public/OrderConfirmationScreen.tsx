import { FormEvent, useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useParams } from "react-router-dom";
import QRCode from "qrcode";
import { apiFetch, ApiError } from "../../shared/api/http-client";
import { copy } from "../../shared/copy";
import { PublicShell } from "./PublicShell";

type OrderStatus =
  | "RESERVADA" | "PAGO_EN_VERIFICACION" | "APROBADA" | "RECHAZADA" | "EXPIRADA" | "CANCELADA" | "REQUIERE_REVISION";

interface OrderDetail {
  id: string;
  publicName: string;
  quantity: number;
  totalValue: number;
  currency: "USDT_BEP20" | "USDC_BEP20";
  status: OrderStatus;
  expiresAt: string;
  numbers: { number: number }[];
}

interface PaymentStatus {
  orderStatus: OrderStatus;
  paymentTxHash: string | null;
  paymentAmountReceived: number | null;
  staffReviewNote: string | null;
  paymentRejectionReason: string | null;
  receivingWalletAddress: string | null;
}

interface SubmitPaymentResult {
  orderStatus: OrderStatus;
  outcome: "aprobado" | "rechazado" | "requiere-revision" | "pendiente";
  reason?: string;
}

const HASH_SUBMISSION_STATUSES: OrderStatus[] = ["RESERVADA", "RECHAZADA", "REQUIERE_REVISION"];

// Prioridad: nota manual del staff (siempre gana, es una decisión humana
// explícita) > motivo automático mapeado a copy localizado > mensaje
// genérico (motivo ausente o código nuevo aún no mapeado en copy.ts).
function resolveStatusMessage(
  staffReviewNote: string | null | undefined,
  paymentRejectionReason: string | null | undefined,
  genericFallback: string,
): string {
  if (staffReviewNote) return staffReviewNote;
  if (paymentRejectionReason && paymentRejectionReason in copy.payments.rejectionReasons) {
    return copy.payments.rejectionReasons[paymentRejectionReason];
  }
  return genericFallback;
}

export function OrderConfirmationScreen() {
  const { accessToken } = useParams<{ accessToken: string }>();
  const queryClient = useQueryClient();

  const orderQuery = useQuery({
    queryKey: ["orders", accessToken],
    queryFn: () => apiFetch<OrderDetail>(`/orders/${accessToken}`),
    refetchInterval: 15_000,
  });
  const paymentStatusQuery = useQuery({
    queryKey: ["orders", accessToken, "payment"],
    queryFn: () => apiFetch<PaymentStatus>(`/orders/${accessToken}/payment`),
    enabled: Boolean(orderQuery.data),
    refetchInterval: 15_000,
  });

  const [txHash, setTxHash] = useState("");
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [remainingSeconds, setRemainingSeconds] = useState<number | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [addressCopied, setAddressCopied] = useState(false);

  useEffect(() => {
    if (!orderQuery.data || orderQuery.data.status !== "RESERVADA") {
      setRemainingSeconds(null);
      return;
    }
    const expiresAt = new Date(orderQuery.data.expiresAt).getTime();
    const tick = () => setRemainingSeconds(Math.max(0, Math.floor((expiresAt - Date.now()) / 1000)));
    tick();
    const interval = setInterval(tick, 1000);
    return () => clearInterval(interval);
  }, [orderQuery.data]);

  const receivingWalletAddress = paymentStatusQuery.data?.receivingWalletAddress ?? null;

  useEffect(() => {
    if (!receivingWalletAddress) {
      setQrDataUrl(null);
      return;
    }
    QRCode.toDataURL(receivingWalletAddress).then(setQrDataUrl);
  }, [receivingWalletAddress]);

  function handleCopyAddress() {
    if (!receivingWalletAddress) return;
    navigator.clipboard.writeText(receivingWalletAddress);
    setAddressCopied(true);
    setTimeout(() => setAddressCopied(false), 2000);
  }

  const submitPaymentMutation = useMutation({
    mutationFn: () =>
      apiFetch<SubmitPaymentResult>(`/orders/${accessToken}/payment`, {
        method: "POST",
        body: JSON.stringify({ txHash }),
      }),
    onSuccess: () => {
      setTxHash("");
      queryClient.invalidateQueries({ queryKey: ["orders", accessToken] });
    },
    onError: (error) => setSubmitError(error instanceof Error ? error.message : copy.payments.submitError),
  });

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setSubmitError(null);
    submitPaymentMutation.mutate();
  }

  if (orderQuery.isError) {
    // Hallazgo real del checkpoint manual (Módulo 4): un 500 real (bug de
    // serialización) y un 404 legítimo mostraban el mismo mensaje "No se
    // encontró la orden.", ocultando que la orden en realidad existía.
    const isNotFound = orderQuery.error instanceof ApiError && orderQuery.error.status === 404;
    return (
      <PublicShell>
        <p className="text-text-secondary">
          {isNotFound ? copy.orders.orderNotFound : copy.orders.orderLoadError}
        </p>
      </PublicShell>
    );
  }

  if (!orderQuery.data) {
    return (
      <PublicShell>
        <p className="text-text-secondary">{copy.common.loading}</p>
      </PublicShell>
    );
  }

  const order = orderQuery.data;
  const paymentStatus = paymentStatusQuery.data;
  const showHashForm = HASH_SUBMISSION_STATUSES.includes(order.status);
  const isExcess =
    order.status === "APROBADA" && paymentStatus?.paymentAmountReceived != null && paymentStatus.paymentAmountReceived > order.totalValue;

  return (
    <PublicShell>
      <h1 className="mb-2 text-xl font-bold text-text-primary">
        {copy.orders.statusLabel}: {copy.orders.statusNames[order.status]}
      </h1>

      {remainingSeconds !== null && (
        <p className="mb-4 text-text-secondary">
          {copy.orders.expiresInLabel(Math.floor(remainingSeconds / 60), remainingSeconds % 60)}
        </p>
      )}

      <p className="mb-2 text-text-primary">
        {copy.orders.quantityLabel}: {order.quantity} — {copy.orders.totalLabel}: {order.totalValue.toFixed(2)} {order.currency}
      </p>

      <p className="mb-4 text-text-secondary">{order.numbers.map((n) => n.number).join(", ")}</p>

      {isExcess && <p className="mb-4 rounded bg-surface-secondary p-3 text-sm text-warning">{copy.payments.excessNotice}</p>}

      {order.status === "REQUIERE_REVISION" && (
        <p className="mb-4 rounded bg-surface-secondary p-3 text-sm text-warning">
          {resolveStatusMessage(
            paymentStatus?.staffReviewNote,
            paymentStatus?.paymentRejectionReason,
            copy.payments.requiresReviewMessage,
          )}
        </p>
      )}

      {order.status === "RECHAZADA" && (
        <p className="mb-4 rounded bg-surface-secondary p-3 text-sm text-warning">
          {resolveStatusMessage(
            paymentStatus?.staffReviewNote,
            paymentStatus?.paymentRejectionReason,
            copy.payments.rejectedGenericMessage,
          )}
        </p>
      )}

      {showHashForm && receivingWalletAddress && (
        <div className="mb-6 max-w-lg rounded-card bg-surface-secondary p-4">
          <h2 className="mb-3 text-lg font-bold text-text-primary">{copy.payments.howToPayTitle}</h2>

          <p className="mb-1 text-sm text-text-secondary">{copy.payments.amountToPayLabel}</p>
          <p className="mb-4 text-lg font-semibold text-text-primary">
            {order.totalValue} {copy.payments.currencyNetworkNames[order.currency] ?? order.currency}
          </p>

          <p className="mb-1 text-sm text-text-secondary">{copy.payments.receivingWalletLabel}</p>
          <div className="mb-4 flex items-center gap-2">
            <p className="break-all text-sm text-text-primary">{receivingWalletAddress}</p>
            <button
              type="button"
              onClick={handleCopyAddress}
              className="shrink-0 rounded border border-white/10 px-3 py-1 text-sm text-text-primary"
            >
              {addressCopied ? copy.payments.addressCopied : copy.payments.copyAddressButton}
            </button>
          </div>

          {qrDataUrl && <img src={qrDataUrl} alt={copy.payments.qrAlt} className="mx-auto h-40 w-40" />}
        </div>
      )}

      {showHashForm && (
        <form onSubmit={handleSubmit} className="max-w-lg space-y-4">
          <div>
            <label className="mb-1 block text-sm text-text-secondary" htmlFor="txHash">
              {copy.payments.txHashLabel}
            </label>
            <input
              id="txHash"
              value={txHash}
              onChange={(e) => setTxHash(e.target.value)}
              className="w-full rounded border border-white/10 bg-surface-secondary px-3 py-2 text-text-primary"
              required
            />
          </div>
          {submitError && <p className="text-sm text-warning">{submitError}</p>}
          <button
            type="submit"
            disabled={submitPaymentMutation.isPending}
            className="w-full rounded bg-brand-gradient py-2 font-semibold text-white"
          >
            {submitPaymentMutation.isPending ? copy.payments.submitting : copy.payments.submitButton}
          </button>
        </form>
      )}
    </PublicShell>
  );
}
