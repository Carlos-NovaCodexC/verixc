import Decimal from "decimal.js";

export type TransferLookupResult =
  | { kind: "not-found" }
  | { kind: "pending-finality" }
  | { kind: "anomaly"; ankrSummary: string; chainstackSummary: string }
  | { kind: "confirmed"; blockNumber: bigint; to: string; tokenContract: string; amount: Decimal };

export type PaymentDecision =
  | { outcome: "aprobado"; note?: "monto-excedente" }
  | { outcome: "rechazado"; reason: "wallet-incorrecta" | "token-incorrecto" }
  | { outcome: "requiere-revision"; reason: "monto-insuficiente" | "anomalia-proveedores" }
  | { outcome: "pendiente"; reason: "no-encontrada" | "finalidad-pendiente" };

export interface PaymentEvaluationInput {
  transfer: TransferLookupResult;
  expectedWallet: string;
  expectedTokenContract: string;
  expectedAmount: number;
}

export function decidePayment(input: PaymentEvaluationInput): PaymentDecision {
  const { transfer, expectedWallet, expectedTokenContract, expectedAmount } = input;

  if (transfer.kind === "not-found") return { outcome: "pendiente", reason: "no-encontrada" };
  if (transfer.kind === "pending-finality") return { outcome: "pendiente", reason: "finalidad-pendiente" };
  if (transfer.kind === "anomaly") return { outcome: "requiere-revision", reason: "anomalia-proveedores" };

  if (transfer.to.toLowerCase() !== expectedWallet.toLowerCase()) {
    return { outcome: "rechazado", reason: "wallet-incorrecta" };
  }
  if (transfer.tokenContract.toLowerCase() !== expectedTokenContract.toLowerCase()) {
    return { outcome: "rechazado", reason: "token-incorrecto" };
  }

  const expected = new Decimal(expectedAmount);
  if (transfer.amount.lessThan(expected)) {
    return { outcome: "requiere-revision", reason: "monto-insuficiente" };
  }
  if (transfer.amount.greaterThan(expected)) {
    return { outcome: "aprobado", note: "monto-excedente" };
  }
  return { outcome: "aprobado" };
}
