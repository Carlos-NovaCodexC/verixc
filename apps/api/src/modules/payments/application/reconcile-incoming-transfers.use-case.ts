import { Inject, Injectable, Logger } from "@nestjs/common";
import Decimal from "decimal.js";
import { RecordAuditEventUseCase } from "../../audit/application/record-audit-event.use-case";
import { NOTIFICATION_PORT, NotificationPort } from "../../auth/domain/notification.port";
import { IncomingTransferRecord, OpenSignedOrder, PAYMENT_WATCHER_REPOSITORY, PaymentWatcherRepository } from "../domain/payment-watcher.repository";
import { PAYMENT_REPOSITORY, PaymentRepository } from "../domain/payment.repository";
import { buildPersistedDecision } from "../domain/persisted-decision";
import { decidePayment } from "../domain/payment-validation-result";
import { BscNetwork, getTokenContractAddress } from "../domain/token-registry";
import { IncomingTransferLog } from "../infrastructure/bsc-provider.client";
import { BscRpcClient } from "../infrastructure/bsc-rpc.client";

const MAX_RANGE_BLOCKS = 1000;
const LOOKBACK_BLOCKS = 1200; // ~1 h en BSC (3 s por bloque); las reservas duran 15 min
const DEFAULT_MONTHLY_CALL_CAP = 1_000_000; // por proveedor; el uso normal ronda ~350 mil/mes
const DEFAULT_ORPHAN_MIN_AMOUNT = "0.1"; // transferencias menores (polvo) sin orden no se guardan

export type WatcherRunResult =
  | { status: "idle" | "paused" | "nothing-new" | "anomaly" | "unavailable" }
  | { status: "ok"; matched: number; orphans: number };

function paidWithinOrderWindow(order: OpenSignedOrder, blockTimestamp: number | undefined): boolean {
  if (blockTimestamp === undefined) return false;
  const at = blockTimestamp * 1000;
  if (at < order.createdAt.getTime()) return false;
  // Una orden ya en verificación (pegó su hash) conserva el pago aunque la reserva haya vencido mientras se verificaba.
  return order.status === "PAGO_EN_VERIFICACION" || at <= order.expiresAt.getTime();
}

function envNumber(name: string, fallback: number): number {
  const parsed = Number(process.env[name]);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

/**
 * Vigilante de pagos (E5): concilia las transferencias entrantes FINALIZADAS con las órdenes abiertas por
 * monto exacto (total + firma). Solo lee la cadena; nunca maneja claves. Aprueba únicamente con coincidencia
 * única y exacta; todo lo demás queda como "huérfana" para el operador (o el pago con hash, que sigue disponible).
 */
@Injectable()
export class ReconcileIncomingTransfersUseCase {
  private readonly logger = new Logger(ReconcileIncomingTransfersUseCase.name);

  constructor(
    @Inject(PAYMENT_WATCHER_REPOSITORY) private readonly watcherRepository: PaymentWatcherRepository,
    @Inject(PAYMENT_REPOSITORY) private readonly paymentRepository: PaymentRepository,
    private readonly bscRpcClient: BscRpcClient,
    private readonly recordAuditEvent: RecordAuditEventUseCase,
    @Inject(NOTIFICATION_PORT) private readonly notificationPort: NotificationPort,
  ) {}

  async execute(now: Date = new Date()): Promise<WatcherRunResult> {
    const month = now.toISOString().slice(0, 7);
    const cap = envNumber("PAYMENT_WATCHER_MONTHLY_CALL_CAP", DEFAULT_MONTHLY_CALL_CAP);

    // Tope de consultas: al alcanzarlo se pausa la revisión automática para no generar cobros del proveedor.
    const overCap = (await this.watcherRepository.getUsage(month)).find((u) => u.calls >= cap);
    if (overCap) {
      if (await this.watcherRepository.markCapAlerted(month, overCap.provider)) {
        await this.recordAuditEvent.execute({
          actorUserId: null, action: "PAYMENT_WATCHER_PAUSED", entityType: "System", entityId: "payment-watcher", ip: null, userAgent: null,
          metadata: { provider: overCap.provider, calls: overCap.calls, cap, month },
        });
        try {
          await this.notificationPort.sendSecurityAlert({
            type: "PAYMENT_WATCHER_PAUSED", userEmail: "sistema", occurredAt: now, provider: overCap.provider, calls: overCap.calls, cap,
          });
        } catch (error) {
          this.logger.error(`No se pudo enviar el aviso de tope de consultas: ${String(error)}`);
        }
      }
      return { status: "paused" };
    }

    const orders = await this.watcherRepository.findOpenSignedOrders(now);
    if (orders.length === 0) return { status: "idle" };

    const network: BscNetwork = process.env.BSC_NETWORK === "mainnet" ? "mainnet" : "testnet";
    const tokenOf = (order: OpenSignedOrder) => getTokenContractAddress(order.currency, network).toLowerCase();
    const tokens = [...new Set(orders.map((o) => getTokenContractAddress(o.currency, network)))];
    const toAddresses = [...new Set(orders.map((o) => o.wallet.toLowerCase()))];

    const scan = await this.bscRpcClient.scanIncomingTransfers({
      tokens, toAddresses, cursor: await this.watcherRepository.getCursor(), maxRange: MAX_RANGE_BLOCKS, lookback: LOOKBACK_BLOCKS,
    });
    await this.watcherRepository.addUsage(month, "ankr", scan.calls.ankr);
    await this.watcherRepository.addUsage(month, "chainstack", scan.calls.chainstack);

    if (scan.kind !== "ok") {
      if (scan.kind === "anomaly") this.logger.warn(`Proveedores RPC no coinciden en las transferencias entrantes: ${scan.ankrSummary} vs ${scan.chainstackSummary}`);
      return { status: scan.kind };
    }

    const orphanMin = new Decimal(process.env.PAYMENT_WATCHER_ORPHAN_MIN_AMOUNT ?? DEFAULT_ORPHAN_MIN_AMOUNT);
    let matched = 0;
    let orphans = 0;
    for (const transfer of scan.transfers) {
      if (await this.watcherRepository.hasIncoming(transfer.txHash, transfer.logIndex)) continue;

      const sameAmount = orders.filter(
        (o) => o.wallet.toLowerCase() === transfer.to.toLowerCase()
          && tokenOf(o) === transfer.tokenContract.toLowerCase()
          && new Decimal(o.payableAmount.toFixed(4)).equals(transfer.amount),
      );
      // El pago debe haberse hecho cuando la orden existía y su reserva seguía vigente: así una transferencia vieja
      // (o tardía) con el mismo monto nunca aprueba a otra persona.
      const candidates = sameAmount.filter((o) => paidWithinOrderWindow(o, transfer.blockTimestamp));

      let orphanNote: string | null = null;
      if (candidates.length === 1) {
        orphanNote = await this.applyMatch(candidates[0], transfer);
        if (orphanNote === null) { matched++; continue; }
      } else if (candidates.length > 1) {
        orphanNote = "varias órdenes abiertas con el mismo monto";
      } else if (sameAmount.length > 0) {
        orphanNote = await this.outsideWindowNote(sameAmount[0], transfer, now);
      } else if (transfer.amount.lessThan(orphanMin)) {
        continue;
      } else {
        orphanNote = await this.closedOrderNote(transfer, orders, now) ?? "ninguna orden abierta tiene este monto exacto";
      }

      await this.watcherRepository.saveIncoming(this.record(transfer, "ORPHAN", null, orphanNote));
      orphans++;
    }

    // Solo se avanza el cursor si todo se procesó: ante un error se reintenta el mismo rango (es idempotente).
    await this.watcherRepository.setCursor(scan.toBlock);
    return { status: "ok", matched, orphans };
  }

  private async outsideWindowNote(order: OpenSignedOrder, transfer: IncomingTransferLog, now: Date): Promise<string> {
    if (transfer.blockTimestamp === undefined) return "no se pudo conocer la hora del bloque de la transferencia";
    const at = transfer.blockTimestamp * 1000;
    if (at < order.createdAt.getTime()) return "la transferencia es anterior a la creación de la orden con ese monto";
    return (await this.closedOrderNote(transfer, [order], now))
      ?? `la transferencia llegó después de vencer la reserva de la orden ${order.orderId} (monto ${order.payableAmount.toFixed(4)})`;
  }

  /** Si una orden ya cerrada tuvo ese monto, lo indica para que el operador la reconozca. */
  private async closedOrderNote(transfer: IncomingTransferLog, openOrders: OpenSignedOrder[], now: Date): Promise<string | null> {
    const currency = openOrders.find((o) => o.wallet.toLowerCase() === transfer.to.toLowerCase())?.currency;
    const currencies = currency ? [currency] : (["USDT_BEP20", "USDC_BEP20"] as const);
    const since = new Date(now.getTime() - 7 * 24 * 3600 * 1000);
    for (const c of currencies) {
      const [closed] = await this.watcherRepository.findClosedOrdersWithAmount(transfer.to, c, transfer.amount.toFixed(4), since);
      if (closed) {
        return `pago tardío: la orden ${closed.orderId} (${closed.status}) tenía este monto y su reserva venció el ${closed.expiresAt.toISOString()}`;
      }
    }
    return null;
  }

  /** Aprueba la orden. Devuelve null si quedó aprobada, o el motivo por el que la transferencia queda huérfana. */
  private async applyMatch(order: OpenSignedOrder, transfer: IncomingTransferLog): Promise<string | null> {
    if (order.status === "PAGO_EN_VERIFICACION") {
      if (order.paymentTxHash?.toLowerCase() !== transfer.txHash.toLowerCase()) return "la orden tiene otro hash en verificación";
    } else {
      const submission = await this.paymentRepository.recordPaymentSubmission(order.orderId, transfer.txHash);
      if (submission.status === "duplicate-hash") return "este hash ya está registrado en otra orden";
      if (submission.status === "order-not-submittable") return "la orden ya no admite pagos (cerrada, vencida o excluida)";
    }

    const confirmed = { kind: "confirmed" as const, blockNumber: transfer.blockNumber, to: transfer.to, tokenContract: transfer.tokenContract, amount: transfer.amount };
    const decision = decidePayment({ transfer: confirmed, expectedWallet: order.wallet, expectedTokenContract: transfer.tokenContract, expectedAmount: order.totalValue });
    if (decision.outcome === "pendiente") return "no se pudo validar la transferencia";

    const persisted = buildPersistedDecision(decision, confirmed, order);
    const applied = await this.paymentRepository.finalizePaymentDecision(order.orderId, persisted);
    if (!applied) {
      await this.recordAuditEvent.execute({
        actorUserId: null, action: "PAYMENT_DECISION_DISCARDED", entityType: "Order", entityId: order.orderId, ip: null, userAgent: null,
        metadata: { outcome: decision.outcome, source: "watcher", txHash: transfer.txHash },
      });
      return "la orden ya no admitía pagos cuando llegó la validación (congelamiento)";
    }

    await this.recordAuditEvent.execute({
      actorUserId: null, action: decision.outcome === "aprobado" ? "PAYMENT_AUTO_APPROVED" : "PAYMENT_VALIDATED", entityType: "Order",
      entityId: order.orderId, ip: null, userAgent: null,
      metadata: {
        source: "watcher", outcome: decision.outcome, txHash: transfer.txHash, amount: transfer.amount.toString(),
        blockNumber: transfer.blockNumber.toString(), from: transfer.from,
      },
    });
    await this.watcherRepository.saveIncoming(this.record(transfer, "MATCHED", order.orderId, null));
    return null;
  }

  private record(t: IncomingTransferLog, status: "MATCHED" | "ORPHAN", orderId: string | null, note: string | null): IncomingTransferRecord {
    return {
      txHash: t.txHash, logIndex: t.logIndex, tokenContract: t.tokenContract, toAddress: t.to, fromAddress: t.from,
      amount: t.amount.toString(), blockNumber: t.blockNumber, status, orderId, note,
    };
  }
}
