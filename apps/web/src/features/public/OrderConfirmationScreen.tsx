import { FormEvent, useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, CheckCircle2, Clock, Send, Wallet, XCircle } from "lucide-react";
import { useParams } from "react-router-dom";
import QRCode from "qrcode";
import { apiFetch, ApiError } from "../../shared/api/http-client";
import { Badge } from "../../shared/components/ui/badge";
import { Button } from "../../shared/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "../../shared/components/ui/card";
import { Input } from "../../shared/components/ui/input";
import { Label } from "../../shared/components/ui/label";
import { copy } from "../../shared/copy";
import { ReservationRing } from "./ReservationRing";
import { metaMaskLink, trustWalletLink } from "./wallet-links";
import { PostponedNotice } from "../postponement/PostponedNotice";
import { usePublicPostponements } from "../postponement/postponements";
import { PublicShell } from "./PublicShell";

const STATUS_BADGE_VARIANT: Record<OrderStatus, "success" | "warning" | "danger" | "neutral"> = {
  RESERVADA: "neutral",
  PAGO_EN_VERIFICACION: "warning",
  APROBADA: "success",
  RECHAZADA: "danger",
  EXPIRADA: "danger",
  CANCELADA: "danger",
  REQUIERE_REVISION: "warning",
  EXCLUIDA_DEVOLUCION: "neutral",
};

const STATUS_ICON: Record<OrderStatus, typeof Clock> = {
  RESERVADA: Clock,
  PAGO_EN_VERIFICACION: Clock,
  APROBADA: CheckCircle2,
  RECHAZADA: XCircle,
  EXPIRADA: XCircle,
  CANCELADA: XCircle,
  REQUIERE_REVISION: AlertTriangle,
  EXCLUIDA_DEVOLUCION: XCircle,
};

const STATUS_ICON_COLOR: Record<"success" | "warning" | "danger" | "neutral", string> = {
  success: "bg-success/15 text-success",
  warning: "bg-warning/15 text-warning",
  danger: "bg-danger/15 text-danger",
  neutral: "bg-surface-secondary text-text-secondary",
};

type OrderStatus =
  | "RESERVADA" | "PAGO_EN_VERIFICACION" | "APROBADA" | "RECHAZADA" | "EXPIRADA" | "CANCELADA" | "REQUIERE_REVISION" | "EXCLUIDA_DEVOLUCION";

interface OrderDetail {
  id: string;
  eventId: string;
  publicName: string;
  quantity: number;
  totalValue: number;
  payableAmount: number | null;
  currency: "USDT_BEP20" | "USDC_BEP20";
  status: OrderStatus;
  expiresAt: string;
  numbers: { number: number }[];
}

interface PaymentStatus {
  orderStatus: OrderStatus;
  paymentTxHash: string | null;
  paymentAmountReceived: number | null;
  payableAmount: number | null;
  excessAmount: string | null;
  staffReviewNote: string | null;
  paymentRejectionReason: string | null;
  receivingWalletAddress: string | null;
  tokenContractAddress?: string | null;
}

interface SubmitPaymentResult {
  orderStatus: OrderStatus;
  outcome: "aprobado" | "rechazado" | "requiere-revision" | "pendiente";
  reason?: string;
}

const WAITING_STATUSES: OrderStatus[] = ["RESERVADA", "PAGO_EN_VERIFICACION"];
const HASH_SUBMISSION_STATUSES: OrderStatus[] = ["RESERVADA", "RECHAZADA", "REQUIERE_REVISION", "EXPIRADA"];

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
    // Mientras se espera el pago se consulta más seguido: el vigilante lo aprueba solo en cuanto la red lo confirma.
    refetchInterval: (query) => (query.state.data && WAITING_STATUSES.includes(query.state.data.status) ? 5_000 : 15_000),
  });
  const postponementsQuery = usePublicPostponements(orderQuery.data?.eventId);
  const refundMutation = useMutation({
    mutationFn: () => apiFetch(`/public/orders/${accessToken}/request-refund`, { method: "POST" }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["orders", accessToken] });
      void queryClient.invalidateQueries({ queryKey: ["orders", accessToken, "payment"] });
    },
  });
  const paymentStatusQuery = useQuery({
    queryKey: ["orders", accessToken, "payment"],
    queryFn: () => apiFetch<PaymentStatus>(`/orders/${accessToken}/payment`),
    enabled: Boolean(orderQuery.data),
    refetchInterval: orderQuery.data && WAITING_STATUSES.includes(orderQuery.data.status) ? 5_000 : 15_000,
  });

  const [txHash, setTxHash] = useState("");
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitNotice, setSubmitNotice] = useState<string | null>(null);
  const [remainingSeconds, setRemainingSeconds] = useState<number | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [addressCopied, setAddressCopied] = useState(false);
  const [amountCopied, setAmountCopied] = useState(false);
  const [linkSaved, setLinkSaved] = useState(false);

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

  function handleSaveLink() {
    navigator.clipboard.writeText(window.location.href);
    setLinkSaved(true);
    setTimeout(() => setLinkSaved(false), 2000);
  }

  function handleCopyAmount(amount: string) {
    navigator.clipboard.writeText(amount);
    setAmountCopied(true);
    setTimeout(() => setAmountCopied(false), 2000);
  }

  const submitPaymentMutation = useMutation({
    mutationFn: () =>
      apiFetch<SubmitPaymentResult>(`/orders/${accessToken}/payment`, {
        method: "POST",
        body: JSON.stringify({ txHash }),
      }),
    onSuccess: (result) => {
      setTxHash("");
      setSubmitNotice(result.reason ? copy.payments.rejectionReasons[result.reason] ?? null : null);
      queryClient.invalidateQueries({ queryKey: ["orders", accessToken] });
    },
    onError: (error) => setSubmitError(error instanceof Error ? error.message : copy.payments.submitError),
  });

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setSubmitError(null);
    setSubmitNotice(null);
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
  const isExpired = order.status === "EXPIRADA";
  // Monto exacto (total + firma de decimales) que el vigilante reconoce solo; las órdenes antiguas solo tienen el total.
  const exactAmount = order.payableAmount !== null && order.payableAmount !== undefined ? order.payableAmount.toFixed(4) : null;
  const tokenContractAddress = paymentStatus?.tokenContractAddress ?? null;
  const payAmount = exactAmount ?? String(order.totalValue);
  const excessAmount = order.status === "APROBADA" ? paymentStatus?.excessAmount ?? null : null;
  const StatusIcon = STATUS_ICON[order.status];

  return (
    <PublicShell>
      <Card className="mb-6 max-w-lg">
        <CardHeader>
          <div className="flex items-center gap-2">
            <div className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full ${STATUS_ICON_COLOR[STATUS_BADGE_VARIANT[order.status]]}`}>
              <StatusIcon className="h-4 w-4" aria-hidden="true" />
            </div>
            <CardTitle>{copy.orders.statusLabel}</CardTitle>
            <Badge variant={STATUS_BADGE_VARIANT[order.status]}>{copy.orders.statusNames[order.status]}</Badge>
          </div>
          {remainingSeconds !== null && <ReservationRing remainingSeconds={remainingSeconds} />}
        </CardHeader>
        <CardContent className="space-y-2 pt-0">
          <p className="text-text-primary">
            {copy.orders.quantityLabel}: {order.quantity} — {copy.orders.totalLabel}: {order.totalValue.toFixed(2)} {order.currency}
          </p>
          <ul aria-label={copy.payments.yourNumbersLabel} className="flex flex-wrap gap-1.5">
            {order.numbers.map((n) => (
              <li key={n.number} className="rounded-lg bg-surface px-2.5 py-1.5 font-mono text-[13px] font-semibold text-text-primary">
                {String(n.number).padStart(2, "0")}
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>

      <div className="mb-4 max-w-lg">
        <Button type="button" variant="secondary" size="sm" onClick={handleSaveLink}>
          {linkSaved ? copy.payments.orderLinkSaved : copy.payments.saveOrderLink}
        </Button>
      </div>

      {order.status === "APROBADA" && (postponementsQuery.data?.length ?? 0) > 0 && (
        <div className="mb-4 max-w-lg space-y-2">
          <PostponedNotice postponements={postponementsQuery.data} />
          <p className="text-sm text-text-secondary">{copy.postponement.refundExplain}</p>
          <Button
            type="button" variant="secondary" size="sm" disabled={refundMutation.isPending}
            onClick={() => { if (window.confirm(copy.postponement.refundConfirm)) refundMutation.mutate(); }}
          >
            {copy.postponement.refundButton}
          </Button>
          {refundMutation.error && (
            <p role="alert" className="text-sm text-danger">
              {refundMutation.error instanceof ApiError && refundMutation.error.message ? refundMutation.error.message : copy.postponement.genericError}
            </p>
          )}
        </div>
      )}

      {excessAmount && (
        <p className="mb-4 flex items-start gap-2 rounded bg-surface-secondary p-3 text-sm text-warning">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{copy.payments.excessPaidNotice(excessAmount, copy.payments.currencyNetworkNames[order.currency] ?? order.currency)}</span>
        </p>
      )}

      {order.status === "REQUIERE_REVISION" && (
        <p className="mb-4 flex items-start gap-2 rounded bg-surface-secondary p-3 text-sm text-warning">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>
            {resolveStatusMessage(
              paymentStatus?.staffReviewNote,
              paymentStatus?.paymentRejectionReason,
              copy.payments.requiresReviewMessage,
            )}
          </span>
        </p>
      )}

      {order.status === "RECHAZADA" && (
        <p className="mb-4 flex items-start gap-2 rounded bg-surface-secondary p-3 text-sm text-warning">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>
            {resolveStatusMessage(
              paymentStatus?.staffReviewNote,
              paymentStatus?.paymentRejectionReason,
              copy.payments.rejectedGenericMessage,
            )}
          </span>
        </p>
      )}

      {showHashForm && !isExpired && receivingWalletAddress && (
        <Card className="mb-6 max-w-lg">
          <CardHeader>
            <div className="flex items-center gap-2">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-brand-primary/15 text-brand-primary">
                <Wallet className="h-4 w-4" aria-hidden="true" />
              </div>
              <CardTitle>{copy.payments.howToPayTitle}</CardTitle>
            </div>
          </CardHeader>
          <CardContent className="space-y-4 pt-0">
            <div>
              <p className="mb-1 text-sm text-text-secondary">{copy.payments.amountToPayLabel}</p>
              <div className="flex flex-wrap items-center gap-2">
                <p className="flex flex-wrap items-baseline gap-x-2">
                  <span className="font-mono text-2xl font-bold text-text-primary">{exactAmount ?? order.totalValue}</span>
                  <span className="text-sm text-text-secondary">{copy.payments.currencyNetworkNames[order.currency] ?? order.currency}</span>
                </p>
                {exactAmount && (
                  <Button type="button" variant="secondary" size="sm" onClick={() => handleCopyAmount(exactAmount)}>
                    {amountCopied ? copy.payments.amountCopied : copy.payments.copyAmountButton}
                  </Button>
                )}
              </div>
              {exactAmount && (
                <p role="note" className="mt-2 flex items-start gap-2 rounded-lg border border-warning/40 bg-warning/10 p-3 text-sm font-medium text-warning">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{copy.payments.exactAmountNotice}</span>
                </p>
              )}
              {order.status === "RESERVADA" && exactAmount && (
                <p className="mt-2 text-xs text-text-secondary">{copy.payments.autoDetecting}</p>
              )}
            </div>

            <div>
              <p className="mb-1 text-sm text-text-secondary">{copy.payments.receivingWalletLabel}</p>
              <div className="flex items-center gap-2">
                <p className="break-all text-sm text-text-primary">{receivingWalletAddress}</p>
                <Button type="button" variant="secondary" size="sm" onClick={handleCopyAddress} className="shrink-0">
                  {addressCopied ? copy.payments.addressCopied : copy.payments.copyAddressButton}
                </Button>
              </div>
            </div>

            <p role="note" className="flex items-start gap-2 text-sm text-text-secondary">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" aria-hidden="true" />
              <span>{copy.payments.bscOnlyNotice}</span>
            </p>

            {tokenContractAddress && receivingWalletAddress && (
              <div className="flex flex-wrap gap-2">
                <Button asChild variant="secondary" size="sm">
                  <a href={trustWalletLink({ wallet: receivingWalletAddress, token: tokenContractAddress, amount: payAmount })} target="_blank" rel="noreferrer">{copy.payments.openTrustWallet}</a>
                </Button>
                <Button asChild variant="secondary" size="sm">
                  <a href={metaMaskLink({ wallet: receivingWalletAddress, token: tokenContractAddress, amount: payAmount })} target="_blank" rel="noreferrer">{copy.payments.openMetaMask}</a>
                </Button>
              </div>
            )}

            {qrDataUrl && (
              <div className="mx-auto w-fit rounded-card border border-white/10 bg-white p-3">
                <img src={qrDataUrl} alt={copy.payments.qrAlt} className="h-40 w-40" />
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {isExpired && (
        <p role="note" className="mb-4 flex items-start gap-2 rounded bg-surface-secondary p-3 text-sm text-warning">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{copy.payments.expiredPaidNotice}</span>
        </p>
      )}

      {submitNotice && (
        <p role="status" className="mb-4 flex items-start gap-2 rounded bg-surface-secondary p-3 text-sm text-warning">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{submitNotice}</span>
        </p>
      )}

      {showHashForm && (
        <Card className="max-w-lg">
          <CardContent className="pt-6">
            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <div className="mb-1 flex items-center gap-2">
                  <Send className="h-4 w-4 text-brand-primary" aria-hidden="true" />
                  <Label htmlFor="txHash">{copy.payments.txHashLabel}</Label>
                </div>
                <p className="mb-2 text-xs text-text-secondary">{copy.payments.hashFallbackNote}</p>
                <Input id="txHash" value={txHash} onChange={(e) => setTxHash(e.target.value)} required />
              </div>
              {submitError && <p className="text-sm text-warning">{submitError}</p>}
              <Button type="submit" disabled={submitPaymentMutation.isPending} className="w-full">
                {submitPaymentMutation.isPending ? copy.payments.submitting : copy.payments.submitButton}
              </Button>
            </form>
          </CardContent>
        </Card>
      )}
    </PublicShell>
  );
}
