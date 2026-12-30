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

export interface PaymentPersistedDecision {
  status: "APROBADA" | "RECHAZADA" | "REQUIERE_REVISION";
  paymentAmountReceived?: string; // string decimal (evita precisión perdida al pasar por number)
  paymentTokenContract?: string;
  paymentBlockNumber?: bigint;
  // Código de motivo (ej. "hash-duplicado", "wallet-incorrecta") para
  // rechazos/revisiones automáticas — nunca una frase ya traducida, el
  // mapeo a texto localizado vive en copy.ts (arquitectura i18n-ready).
  rejectionReason?: string;
}

export type RecordPaymentSubmissionResult = { status: "recorded" } | { status: "duplicate-hash" };

export interface PaymentReviewQueue {
  requiresReview: PaymentReviewRow[];
  recentlyRejected: PaymentReviewRow[];
  stalePendingVerification: PaymentReviewRow[];
}

export interface PaymentStatusView {
  orderStatus: OrderStatus;
  paymentTxHash: string | null;
  paymentAmountReceived: number | null;
  staffReviewNote: string | null;
  paymentRejectionReason: string | null;
  receivingWalletAddress: string | null;
}

export interface PaymentRepository {
  incrementSubmissionAttempts(orderId: string): Promise<number>;
  recordPaymentSubmission(orderId: string, txHash: string): Promise<RecordPaymentSubmissionResult>;
  finalizePaymentDecision(orderId: string, decision: PaymentPersistedDecision): Promise<void>;
  reviewPayment(orderId: string, status: "APROBADA" | "RECHAZADA", note: string | null): Promise<void>;
  listReviewQueue(now: Date): Promise<PaymentReviewQueue>;
  listRefundQueue(): Promise<RefundQueueRow[]>;
  getPaymentStatus(orderId: string): Promise<PaymentStatusView>;
}
