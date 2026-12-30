import { OrderCurrency, OrderStatus } from "../../orders/domain/order";
import { RecordPaymentSubmissionResult } from "./payment.repository";

export const PAYMENT_WATCHER_REPOSITORY = Symbol("PaymentWatcherRepository");

/** Orden abierta con monto firmado, candidata a recibir un pago automático. */
export interface OpenSignedOrder {
  orderId: string;
  status: OrderStatus;
  wallet: string;
  currency: OrderCurrency;
  payableAmount: number;
  totalValue: number;
  paymentTxHash: string | null;
}

export type IncomingTransferStatus = "MATCHED" | "ORPHAN";

export interface IncomingTransferRecord {
  txHash: string;
  logIndex: number;
  tokenContract: string;
  toAddress: string;
  fromAddress: string;
  amount: string;
  blockNumber: bigint;
  status: IncomingTransferStatus;
  orderId: string | null;
  note: string | null;
}

export interface OrphanTransferRow extends IncomingTransferRecord {
  id: string;
  createdAt: Date;
}

export interface RpcUsageRow {
  provider: string;
  calls: number;
  capAlertedAt: Date | null;
}

export interface PaymentWatcherRepository {
  getCursor(): Promise<bigint | null>;
  setCursor(block: bigint): Promise<void>;
  findOpenSignedOrders(now: Date): Promise<OpenSignedOrder[]>;
  hasIncoming(txHash: string, logIndex: number): Promise<boolean>;
  /** false si esa transferencia ya estaba guardada. */
  saveIncoming(record: IncomingTransferRecord): Promise<boolean>;
  listOrphans(limit: number): Promise<OrphanTransferRow[]>;
  addUsage(month: string, provider: string, calls: number): Promise<number>;
  getUsage(month: string): Promise<RpcUsageRow[]>;
  /** true solo la primera vez en el mes (para avisar una sola vez). */
  markCapAlerted(month: string, provider: string): Promise<boolean>;
}

export type { RecordPaymentSubmissionResult };
