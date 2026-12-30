import { Inject, Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { OrderStatus } from "@prisma/client";
import { PrismaService } from "../../../core/prisma/prisma.service";
import {
  PaymentRepository, PaymentReviewRow, PaymentReviewQueue, PaymentStatusView,
  ApproveReviewedPaymentResult, PaymentPersistedDecision, RecordPaymentSubmissionResult, RefundQueueRow,
} from "../domain/payment.repository";

// Estados desde los que un pago puede enviarse / decidirse / revisarse. EXCLUIDA_DEVOLUCION y
// APROBADA quedan fuera a propósito: tras el congelamiento ninguna orden cambia de estado.
const SUBMITTABLE_STATUSES: OrderStatus[] = ["RESERVADA", "RECHAZADA", "REQUIERE_REVISION"];
const DECIDABLE_STATUSES: OrderStatus[] = ["RESERVADA", "RECHAZADA", "REQUIERE_REVISION", "PAGO_EN_VERIFICACION"];
const REVIEWABLE_STATUSES: OrderStatus[] = ["REQUIERE_REVISION", "RECHAZADA", "PAGO_EN_VERIFICACION"];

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
      const updated = await this.prisma.order.updateMany({
        where: { id: orderId, status: { in: SUBMITTABLE_STATUSES } },
        data: { paymentTxHash: txHash, status: "PAGO_EN_VERIFICACION", paymentSubmittedAt: new Date() },
      });
      if (updated.count === 0) return { status: "order-not-submittable" };
      return { status: "recorded" };
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        return { status: "duplicate-hash" };
      }
      throw error;
    }
  }

  async recordLatePaymentSubmission(orderId: string, txHash: string): Promise<RecordPaymentSubmissionResult> {
    try {
      const updated = await this.prisma.order.updateMany({
        where: { id: orderId, status: "EXPIRADA", event: { status: "ACTIVA", freeze: null } },
        data: { paymentTxHash: txHash, status: "PAGO_EN_VERIFICACION", paymentSubmittedAt: new Date() },
      });
      if (updated.count === 0) return { status: "order-not-submittable" };
      return { status: "recorded" };
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") return { status: "duplicate-hash" };
      throw error;
    }
  }

  async finalizePaymentDecision(orderId: string, decision: PaymentPersistedDecision): Promise<boolean> {
    // Guarda de estado atómica: una orden que el congelamiento ya excluyó (o que ya no está en
    // un estado de pago) nunca se "revive" por una validación que llegó tarde.
    const updated = await this.prisma.order.updateMany({
      where: { id: orderId, status: { in: DECIDABLE_STATUSES } },
      data: {
        status: decision.status,
        paymentValidatedAt: new Date(),
        ...(decision.status === "APROBADA" && { approvedAt: new Date() }),
        ...(decision.paymentAmountReceived !== undefined && { paymentAmountReceived: decision.paymentAmountReceived }),
        ...(decision.paymentTokenContract !== undefined && { paymentTokenContract: decision.paymentTokenContract }),
        ...(decision.paymentBlockNumber !== undefined && { paymentBlockNumber: decision.paymentBlockNumber }),
        ...(decision.excessAmount !== undefined && { excessAmount: decision.excessAmount }),
        ...(decision.rejectionReason !== undefined && { paymentRejectionReason: decision.rejectionReason }),
      },
    });
    return updated.count === 1;
  }

  async approveReviewedPayment(orderId: string, note: string | null): Promise<ApproveReviewedPaymentResult> {
    return this.prisma.$transaction(async (tx) => {
      const order = await tx.order.findUnique({
        where: { id: orderId },
        select: { status: true, eventId: true, numbers: { select: { number: true } }, event: { select: { maxBuyersPerNumber: true } } },
      });
      if (!order || !REVIEWABLE_STATUSES.includes(order.status)) return { status: "not-reviewable" } as const;

      // Mismo orden de bloqueo que reserveOrder: evita carreras con quien reserva esos números en este instante.
      const numbers = order.numbers.map((n) => n.number).sort((a, b) => a - b);
      for (const number of numbers) {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`${order.eventId}:${number}`}, 0))`;
      }
      const counts = await tx.orderNumber.groupBy({
        by: ["number"],
        where: {
          eventId: order.eventId, number: { in: numbers }, orderId: { not: orderId },
          order: {
            OR: [
              { status: { in: ["PAGO_EN_VERIFICACION", "APROBADA", "REQUIERE_REVISION"] } },
              { status: "RESERVADA", expiresAt: { gt: new Date() } },
            ],
          },
        },
        _count: true,
      });
      const taken = numbers.filter((n) => (counts.find((c) => c.number === n)?._count ?? 0) >= order.event.maxBuyersPerNumber);
      if (taken.length > 0) {
        await tx.order.update({
          where: { id: orderId },
          data: {
            status: "EXCLUIDA_DEVOLUCION",
            staffReviewNote: `Pago válido pero los números ${taken.join(", ")} ya fueron tomados por otra persona: corresponde devolver.${note ? ` Nota: ${note}` : ""}`,
          },
        });
        return { status: "numbers-taken", numbers: taken } as const;
      }
      await tx.order.update({ where: { id: orderId }, data: { status: "APROBADA", staffReviewNote: note, approvedAt: new Date() } });
      return { status: "approved" } as const;
    });
  }

  async reviewPayment(orderId: string, status: "APROBADA" | "RECHAZADA", note: string | null): Promise<boolean> {
    const updated = await this.prisma.order.updateMany({
      where: { id: orderId, status: { in: REVIEWABLE_STATUSES } },
      data: { status, staffReviewNote: note, ...(status === "APROBADA" && { approvedAt: new Date() }) },
    });
    return updated.count === 1;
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
        status: true, paymentTxHash: true, paymentAmountReceived: true, payableAmount: true, excessAmount: true,
        staffReviewNote: true, paymentRejectionReason: true,
        event: { select: { receivingWalletAddress: true } },
      },
    });
    return {
      orderStatus: order.status as PaymentStatusView["orderStatus"],
      paymentTxHash: order.paymentTxHash,
      paymentAmountReceived: order.paymentAmountReceived ? Number(order.paymentAmountReceived) : null,
      payableAmount: order.payableAmount ? Number(order.payableAmount) : null,
      excessAmount: order.excessAmount ? order.excessAmount.toString() : null,
      staffReviewNote: order.staffReviewNote,
      paymentRejectionReason: order.paymentRejectionReason,
      receivingWalletAddress: order.event.receivingWalletAddress,
    };
  }
}
