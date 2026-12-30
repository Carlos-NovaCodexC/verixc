import { computeExcess } from "./payable-amount";
import { PaymentPersistedDecision } from "./payment.repository";
import { PaymentDecision, TransferLookupResult } from "./payment-validation-result";

const OUTCOME_TO_STATUS = { aprobado: "APROBADA", rechazado: "RECHAZADA", "requiere-revision": "REQUIERE_REVISION" } as const;

/** Convierte la decisión de `decidePayment` (ya no "pendiente") en lo que se guarda en la orden. Compartido por el pago con hash y el vigilante. */
export function buildPersistedDecision(
  decision: Exclude<PaymentDecision, { outcome: "pendiente" }>,
  transfer: TransferLookupResult,
  order: { payableAmount: number | null; totalValue: number },
): PaymentPersistedDecision {
  const persisted: PaymentPersistedDecision = { status: OUTCOME_TO_STATUS[decision.outcome] };
  if (transfer.kind === "confirmed") {
    persisted.paymentAmountReceived = transfer.amount.toFixed(18);
    persisted.paymentTokenContract = transfer.tokenContract;
    persisted.paymentBlockNumber = transfer.blockNumber;
    if (decision.outcome === "aprobado") {
      const excess = computeExcess(
        transfer.amount.toString(), order.payableAmount === null ? null : order.payableAmount.toFixed(4), String(order.totalValue),
      );
      if (excess !== null) persisted.excessAmount = excess;
    }
  }
  if (decision.outcome === "rechazado" || decision.outcome === "requiere-revision") persisted.rejectionReason = decision.reason;
  return persisted;
}
