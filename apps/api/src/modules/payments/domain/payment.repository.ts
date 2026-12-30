import { OrderCurrency, OrderStatus } from "../../orders/domain/order";

export const PAYMENT_REPOSITORY = Symbol("PaymentRepository");

export interface PaymentReviewRow {
  orderId: string;
  accessToken: string;
  publicName: string;
  eventId: string;
  totalValue: number;
  currency: OrderCurrency;
  status: OrderStatus;
  paymentTxHash: string | null;
  paymentTokenContract: string | null;
  paymentAmountReceived: number | null;
  paymentSubmittedAt: Date | null;
  staffReviewNote: string | null;
}

export interface RefundQueueRow extends PaymentReviewRow {
  whatsapp: string;
  telegram: string | null;
  eventName: string;
}

export type ApproveReviewedPaymentResult =
  | { status: "approved" }
  | { status: "not-reviewable" }
  | { status: "numbers-taken"; numbers: number[] };

export interface PaymentPersistedDecision {
  status: "APROBADA" | "RECHAZADA" | "REQUIERE_REVISION";
  paymentAmountReceived?: string; // string decimal (evita precisión perdida al pasar por number)
  paymentTokenContract?: string;
  paymentBlockNumber?: bigint;
  // Pagó de más sobre el monto a pagar (texto decimal).
  excessAmount?: string;
  // Código de motivo (ej. "hash-duplicado", "wallet-incorrecta") para
  // rechazos/revisiones automáticas — nunca una frase ya traducida, el
  // mapeo a texto localizado vive en copy.ts (arquitectura i18n-ready).
  rejectionReason?: string;
}

export type RecordPaymentSubmissionResult =
  | { status: "recorded" }
  | { status: "duplicate-hash" }
  // La orden ya no admite pagos (p. ej. quedó EXCLUIDA_DEVOLUCION en el congelamiento).
  | { status: "order-not-submittable" };

export interface PaymentReviewQueue {
  requiresReview: PaymentReviewRow[];
  recentlyRejected: PaymentReviewRow[];
  stalePendingVerification: PaymentReviewRow[];
}

export interface PaymentStatusView {
  orderStatus: OrderStatus;
  paymentTxHash: string | null;
  paymentAmountReceived: number | null;
  // Monto exacto a pagar (total + firma) y lo pagado de más, si hubo.
  payableAmount: number | null;
  excessAmount: string | null;
  staffReviewNote: string | null;
  paymentRejectionReason: string | null;
  receivingWalletAddress: string | null;
}

export interface PaymentRepository {
  incrementSubmissionAttempts(orderId: string): Promise<number>;
  recordPaymentSubmission(orderId: string, txHash: string): Promise<RecordPaymentSubmissionResult>;
  // false = la orden ya no estaba en un estado que admita la decisión (p. ej. EXCLUIDA_DEVOLUCION): no se tocó.
  /** Como recordPaymentSubmission pero para una orden EXPIRADA; solo si el evento sigue activo y NO está congelado. */
  recordLatePaymentSubmission(orderId: string, txHash: string): Promise<RecordPaymentSubmissionResult>;
  finalizePaymentDecision(orderId: string, decision: PaymentPersistedDecision): Promise<boolean>;
  /**
   * Aprobación manual: en una sola transacción comprueba que TODOS los números de la orden sigan disponibles
   * (p. ej. un pago tardío de una reserva vencida cuyos números ya tomó otra persona). Si alguno ya no lo está,
   * no aprueba y deja la orden en EXCLUIDA_DEVOLUCION (cola de devoluciones).
   */
  approveReviewedPayment(orderId: string, note: string | null): Promise<ApproveReviewedPaymentResult>;
  reviewPayment(orderId: string, status: "APROBADA" | "RECHAZADA", note: string | null): Promise<boolean>;
  listReviewQueue(now: Date): Promise<PaymentReviewQueue>;
  listRefundQueue(): Promise<RefundQueueRow[]>;
  getPaymentStatus(orderId: string): Promise<PaymentStatusView>;
}
