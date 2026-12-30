import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException } from "@nestjs/common";
import { RecordAuditEventUseCase } from "../../audit/application/record-audit-event.use-case";
import { EVENT_REPOSITORY, EventRepository } from "../../campaigns/domain/event.repository";
import { OrderStatus } from "../../orders/domain/order";
import { ORDER_REPOSITORY, OrderRepository } from "../../orders/domain/order.repository";
import { decidePayment } from "../domain/payment-validation-result";
import { PAYMENT_REPOSITORY, PaymentPersistedDecision, PaymentRepository } from "../domain/payment.repository";
import { BscNetwork, getTokenContractAddress } from "../domain/token-registry";
import { BscRpcClient } from "../infrastructure/bsc-rpc.client";

const RESUBMITTABLE_STATUSES: OrderStatus[] = ["RESERVADA", "RECHAZADA", "REQUIERE_REVISION"];
const MAX_SUBMISSION_ATTEMPTS = 5;
const HASH_FORMAT = /^0x[0-9a-fA-F]{64}$/;

const OUTCOME_TO_STATUS: Record<"aprobado" | "rechazado" | "requiere-revision", "APROBADA" | "RECHAZADA" | "REQUIERE_REVISION"> = {
  aprobado: "APROBADA",
  rechazado: "RECHAZADA",
  "requiere-revision": "REQUIERE_REVISION",
};

export interface SubmitPaymentHashInput {
  accessToken: string;
  txHash: string;
  ip: string | null;
  userAgent: string | null;
}

export interface SubmitPaymentHashResult {
  orderStatus: OrderStatus;
  outcome: "aprobado" | "rechazado" | "requiere-revision" | "pendiente";
  reason?: string;
}

@Injectable()
export class SubmitPaymentHashUseCase {
  constructor(
    @Inject(ORDER_REPOSITORY) private readonly orderRepository: OrderRepository,
    @Inject(EVENT_REPOSITORY) private readonly eventRepository: EventRepository,
    @Inject(PAYMENT_REPOSITORY) private readonly paymentRepository: PaymentRepository,
    private readonly bscRpcClient: BscRpcClient,
    private readonly recordAuditEvent: RecordAuditEventUseCase,
  ) {}

  async execute(input: SubmitPaymentHashInput): Promise<SubmitPaymentHashResult> {
    const order = await this.orderRepository.findByAccessToken(input.accessToken);
    if (!order) throw new NotFoundException("orden no encontrada");
    if (!RESUBMITTABLE_STATUSES.includes(order.status)) {
      throw new ConflictException("esta orden no admite el envío de un comprobante en su estado actual");
    }
    if (!HASH_FORMAT.test(input.txHash)) {
      throw new BadRequestException("el hash de la transacción no tiene un formato válido");
    }

    const attempts = await this.paymentRepository.incrementSubmissionAttempts(order.id);
    if (attempts > MAX_SUBMISSION_ATTEMPTS) {
      throw new ConflictException("se alcanzó el límite de intentos, contacta soporte");
    }

    const submission = await this.paymentRepository.recordPaymentSubmission(order.id, input.txHash);
    if (submission.status === "duplicate-hash") {
      await this.paymentRepository.finalizePaymentDecision(order.id, { status: "RECHAZADA", rejectionReason: "hash-duplicado" });
      await this.recordAuditEvent.execute({
        actorUserId: null, action: "PAYMENT_REJECTED", entityType: "Order", entityId: order.id,
        ip: input.ip, userAgent: input.userAgent,
        metadata: { reason: "hash-duplicado", attemptedHash: input.txHash },
      });
      return { orderStatus: "RECHAZADA", outcome: "rechazado", reason: "hash-duplicado" };
    }

    if (submission.status === "order-not-submittable") {
      throw new ConflictException("esta orden ya no admite pagos (el evento cerró o la orden fue excluida)");
    }

    const event = await this.eventRepository.findById(order.eventId);
    if (!event?.receivingWalletAddress) {
      throw new ConflictException("el evento no tiene wallet receptora configurada");
    }

    const network: BscNetwork = process.env.BSC_NETWORK === "mainnet" ? "mainnet" : "testnet";
    const expectedTokenContract = getTokenContractAddress(order.currency, network);
    const transfer = await this.bscRpcClient.getConfirmedTransfer(input.txHash, {
      to: event.receivingWalletAddress,
      tokenContract: expectedTokenContract,
    });
    const decision = decidePayment({
      transfer,
      expectedWallet: event.receivingWalletAddress,
      expectedTokenContract,
      expectedAmount: order.totalValue,
    });

    if (decision.outcome === "pendiente") {
      return { orderStatus: "PAGO_EN_VERIFICACION", outcome: "pendiente", reason: decision.reason };
    }

    const finalStatus = OUTCOME_TO_STATUS[decision.outcome];
    const persisted: PaymentPersistedDecision = { status: finalStatus };
    if (transfer.kind === "confirmed") {
      persisted.paymentAmountReceived = transfer.amount.toFixed(18);
      persisted.paymentTokenContract = transfer.tokenContract;
      persisted.paymentBlockNumber = transfer.blockNumber;
    }
    if (decision.outcome === "rechazado" || decision.outcome === "requiere-revision") {
      persisted.rejectionReason = decision.reason;
    }
    const applied = await this.paymentRepository.finalizePaymentDecision(order.id, persisted);
    if (!applied) {
      // El congelamiento excluyó la orden mientras se validaba el pago en la cadena.
      await this.recordAuditEvent.execute({
        actorUserId: null, action: "PAYMENT_DECISION_DISCARDED", entityType: "Order", entityId: order.id,
        ip: input.ip, userAgent: input.userAgent, metadata: { outcome: decision.outcome },
      });
      throw new ConflictException("esta orden ya no admite pagos (el evento cerró o la orden fue excluida)");
    }

    const reason = "reason" in decision ? decision.reason : decision.note;
    await this.recordAuditEvent.execute({
      actorUserId: null, action: "PAYMENT_VALIDATED", entityType: "Order", entityId: order.id,
      ip: input.ip, userAgent: input.userAgent,
      metadata: { outcome: decision.outcome, reason },
    });

    return { orderStatus: finalStatus, outcome: decision.outcome, reason };
  }
}
