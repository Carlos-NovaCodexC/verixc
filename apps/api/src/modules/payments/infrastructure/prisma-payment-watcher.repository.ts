import { Inject, Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../../../core/prisma/prisma.service";
import {
  ClosedOrderWithAmount, IncomingTransferRecord, OpenSignedOrder, OrphanTransferRow, PaymentWatcherRepository, RpcUsageRow,
} from "../domain/payment-watcher.repository";

const CURSOR_ID = "main";

@Injectable()
export class PrismaPaymentWatcherRepository implements PaymentWatcherRepository {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async getCursor(): Promise<bigint | null> {
    const row = await this.prisma.paymentWatcherState.findUnique({ where: { id: CURSOR_ID } });
    return row ? row.lastScannedBlock : null;
  }

  async setCursor(block: bigint): Promise<void> {
    await this.prisma.paymentWatcherState.upsert({
      where: { id: CURSOR_ID }, create: { id: CURSOR_ID, lastScannedBlock: block }, update: { lastScannedBlock: block },
    });
  }

  async findOpenSignedOrders(now: Date): Promise<OpenSignedOrder[]> {
    const rows = await this.prisma.order.findMany({
      where: {
        payableAmount: { not: null },
        event: { receivingWalletAddress: { not: null }, status: "ACTIVA" },
        OR: [{ status: "PAGO_EN_VERIFICACION" }, { status: "RESERVADA", expiresAt: { gt: now } }],
      },
      select: {
        id: true, status: true, currency: true, payableAmount: true, totalValue: true, paymentTxHash: true, createdAt: true, expiresAt: true,
        event: { select: { receivingWalletAddress: true } },
      },
    });
    return rows.map((r) => ({
      orderId: r.id, status: r.status as OpenSignedOrder["status"], wallet: r.event.receivingWalletAddress!,
      currency: r.currency as OpenSignedOrder["currency"], payableAmount: Number(r.payableAmount), totalValue: Number(r.totalValue),
      paymentTxHash: r.paymentTxHash, createdAt: r.createdAt, expiresAt: r.expiresAt,
    }));
  }

  async findClosedOrdersWithAmount(wallet: string, currency: OpenSignedOrder["currency"], payableAmount: string, since: Date): Promise<ClosedOrderWithAmount[]> {
    const rows = await this.prisma.order.findMany({
      where: {
        currency, payableAmount, expiresAt: { gte: since },
        event: { receivingWalletAddress: { equals: wallet, mode: "insensitive" } },
        NOT: { OR: [{ status: "PAGO_EN_VERIFICACION" }, { status: "RESERVADA", expiresAt: { gt: new Date() } }] },
      },
      orderBy: { expiresAt: "desc" }, take: 1, select: { id: true, status: true, expiresAt: true },
    });
    return rows.map((r) => ({ orderId: r.id, status: r.status, expiresAt: r.expiresAt }));
  }

  async hasIncoming(txHash: string, logIndex: number): Promise<boolean> {
    const row = await this.prisma.incomingTransfer.findUnique({
      where: { txHash_logIndex: { txHash: txHash.toLowerCase(), logIndex } }, select: { id: true },
    });
    return row !== null;
  }

  async saveIncoming(record: IncomingTransferRecord): Promise<boolean> {
    try {
      await this.prisma.incomingTransfer.create({ data: { ...record, txHash: record.txHash.toLowerCase() } });
      return true;
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") return false;
      throw error;
    }
  }

  async listOrphans(limit: number): Promise<OrphanTransferRow[]> {
    const rows = await this.prisma.incomingTransfer.findMany({
      where: { status: "ORPHAN" }, orderBy: { createdAt: "desc" }, take: limit,
    });
    return rows.map((r) => ({
      id: r.id, createdAt: r.createdAt, txHash: r.txHash, logIndex: r.logIndex, tokenContract: r.tokenContract,
      toAddress: r.toAddress, fromAddress: r.fromAddress, amount: r.amount.toString(), blockNumber: r.blockNumber,
      status: "ORPHAN", orderId: r.orderId, note: r.note,
    }));
  }

  async addUsage(month: string, provider: string, calls: number): Promise<number> {
    const row = await this.prisma.rpcUsage.upsert({
      where: { month_provider: { month, provider } }, create: { month, provider, calls }, update: { calls: { increment: calls } },
    });
    return row.calls;
  }

  async getUsage(month: string): Promise<RpcUsageRow[]> {
    const rows = await this.prisma.rpcUsage.findMany({ where: { month } });
    return rows.map((r) => ({ provider: r.provider, calls: r.calls, capAlertedAt: r.capAlertedAt }));
  }

  async markCapAlerted(month: string, provider: string): Promise<boolean> {
    const updated = await this.prisma.rpcUsage.updateMany({ where: { month, provider, capAlertedAt: null }, data: { capAlertedAt: new Date() } });
    return updated.count === 1;
  }
}
