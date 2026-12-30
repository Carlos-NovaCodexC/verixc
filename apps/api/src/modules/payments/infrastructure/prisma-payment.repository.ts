import { Inject, Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../../../core/prisma/prisma.service";
import {
  PaymentRepository, PaymentReviewRow, PaymentReviewQueue, PaymentStatusView,
  PaymentPersistedDecision, RecordPaymentSubmissionResult, RefundQueueRow,
} from "../domain/payment.repository";

const STALE_PENDING_VERIFICATION_MINUTES = 10;
const RECENTLY_REJECTED_DAYS = 30;

type OrderRow = {
  id: string; accessToken: string; publicName: string; eventId: string;
  totalValue: Prisma.Decimal; currency: string; status: string;
  paymentTxHash: string | null; paymentTokenContract: string | null;
  paymentAmountReceived: Prisma.Decimal | null; paymentSubmittedAt: Date | null;
  staffReviewNote: string | null;
};

function toReviewRow(order: OrderRow): PaymentReviewRow {
  return {
    orderId: order.id,
    accessToken: order.accessToken,
    publicName: order.publicName,
    eventId: order.eventId,
    totalValue: Number(order.totalValue),
    currency: order.currency as PaymentReviewRow["currency"],
    status: order.status as PaymentReviewRow["status"],
    paymentTxHash: order.paymentTxHash,
    paymentTokenContract: order.paymentTokenContract,
    paymentAmountReceived: order.paymentAmountReceived ? Number(order.paymentAmountReceived) : null,
    paymentSubmittedAt: order.paymentSubmittedAt,
    staffReviewNote: order.staffReviewNote,
  };
}

@Injectable()
export class PrismaPaymentRepository implements PaymentRepository {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async incrementSubmissionAttempts(orderId: string): Promise<number> {
    const updated = await this.prisma.order.update({
      where: { id: orderId },
      data: { paymentSubmissionAttempts: { increment: 1 } },
      select: { paymentSubmissionAttempts: true },
    });
    return updated.paymentSubmissionAttempts;
  }

  async recordPaymentSubmission(orderId: string, txHash: string): Promise<RecordPaymentSubmissionResult> {
    try {
      await this.prisma.order.update({
        where: { id: orderId },
        data: { paymentTxHash: txHash, status: "PAGO_EN_VERIFICACION", paymentSubmittedAt: new Date() },
      });
      return { status: "recorded" };
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        return { status: "duplicate-hash" };
      }
      throw error;
    }
  }

  async finalizePaymentDecision(orderId: string, decision: PaymentPersistedDecision): Promise<void> {
    await this.prisma.order.update({
      where: { id: orderId },
      data: {
        status: decision.status,
        paymentValidatedAt: new Date(),
        ...(decision.paymentAmountReceived !== undefined && { paymentAmountReceived: decision.paymentAmountReceived }),
        ...(decision.paymentTokenContract !== undefined && { paymentTokenContract: decision.paymentTokenContract }),
        ...(decision.paymentBlockNumber !== undefined && { paymentBlockNumber: decision.paymentBlockNumber }),
        ...(decision.rejectionReason !== undefined && { paymentRejectionReason: decision.rejectionReason }),
      },
    });
  }

  async reviewPayment(orderId: string, status: "APROBADA" | "RECHAZADA", note: string | null): Promise<void> {
    await this.prisma.order.update({ where: { id: orderId }, data: { status, staffReviewNote: note } });
  }

  async listReviewQueue(now: Date): Promise<PaymentReviewQueue> {
    const staleThreshold = new Date(now.getTime() - STALE_PENDING_VERIFICATION_MINUTES * 60_000);
    const rejectedSince = new Date(now.getTime() - RECENTLY_REJECTED_DAYS * 24 * 60 * 60_000);

    const [requiresReview, recentlyRejected, stalePendingVerification] = await Promise.all([
      this.prisma.order.findMany({ where: { status: "REQUIERE_REVISION" } }),
      this.prisma.order.findMany({ where: { status: "RECHAZADA", updatedAt: { gte: rejectedSince } } }),
      this.prisma.order.findMany({
        where: { status: "PAGO_EN_VERIFICACION", paymentSubmittedAt: { lte: staleThreshold } },
      }),
    ]);

    return {
      requiresReview: requiresReview.map(toReviewRow),
      recentlyRejected: recentlyRejected.map(toReviewRow),
      stalePendingVerification: stalePendingVerification.map(toReviewRow),
    };
  }

  async listRefundQueue(): Promise<RefundQueueRow[]> {
    const orders = await this.prisma.order.findMany({
      where: { status: "EXCLUIDA_DEVOLUCION" },
      orderBy: { updatedAt: "asc" },
      include: { event: { select: { name: true } } },
    });
    return orders.map((o) => ({
      ...toReviewRow(o), whatsapp: o.whatsapp, telegram: o.telegram, eventName: o.event.name,
    }));
  }

  async getPaymentStatus(orderId: string): Promise<PaymentStatusView> {
    const order = await this.prisma.order.findUniqueOrThrow({
      where: { id: orderId },
      select: {
        status: true, paymentTxHash: true, paymentAmountReceived: true,
        staffReviewNote: true, paymentRejectionReason: true,
        event: { select: { receivingWalletAddress: true } },
      },
    });
    return {
      orderStatus: order.status as PaymentStatusView["orderStatus"],
      paymentTxHash: order.paymentTxHash,
      paymentAmountReceived: order.paymentAmountReceived ? Number(order.paymentAmountReceived) : null,
      staffReviewNote: order.staffReviewNote,
      paymentRejectionReason: order.paymentRejectionReason,
      receivingWalletAddress: order.event.receivingWalletAddress,
    };
  }
}
