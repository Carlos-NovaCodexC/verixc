import { Inject, Injectable } from "@nestjs/common";
import { PrismaService } from "../../../core/prisma/prisma.service";
import {
  AuditParticipant, DrawResultForAudit, EventForAudit, FreezeForAudit, PrizeDeliveryForAudit, ReceivingWalletForAudit, WinnerForAudit,
} from "../domain/public-audit-data";
import { PublicAuditDataRepository } from "../domain/public-audit-data.repository";

@Injectable()
export class PrismaPublicAuditDataRepository implements PublicAuditDataRepository {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async findEventForAudit(eventId: string): Promise<EventForAudit | null> {
    const event = await this.prisma.event.findUnique({
      where: { id: eventId },
      select: {
        id: true, campaignId: true, name: true, eventDate: true, salesCutoffMinutes: true, selectionMethod: true,
        numberPrice: true, digitCount: true, drawRuleVersion: true, campaign: { select: { name: true, currency: true } },
      },
    });
    if (!event) return null;
    return {
      id: event.id, campaignId: event.campaignId, campaignName: event.campaign.name, eventName: event.name,
      eventDate: event.eventDate, salesCutoffMinutes: event.salesCutoffMinutes, selectionMethod: event.selectionMethod,
      currency: event.campaign.currency, numberPrice: Number(event.numberPrice), digitCount: event.digitCount, drawRuleVersion: event.drawRuleVersion,
    };
  }

  async listApprovedParticipantsBeforeCutoff(eventId: string, cutoffAt: Date): Promise<AuditParticipant[]> {
    const orders = await this.prisma.order.findMany({
      where: { eventId, status: "APROBADA", createdAt: { lte: cutoffAt } },
      select: { publicName: true, numbers: { select: { number: true } } },
      orderBy: { createdAt: "asc" },
    });
    return orders.map((o) => ({ publicName: o.publicName, numbers: o.numbers.map((n) => n.number) }));
  }

  async listApprovedParticipants(eventId: string): Promise<AuditParticipant[]> {
    const orders = await this.prisma.order.findMany({
      where: { eventId, status: "APROBADA" },
      select: { publicName: true, numbers: { select: { number: true } } },
      orderBy: { createdAt: "asc" },
    });
    return orders.map((o) => ({ publicName: o.publicName, numbers: o.numbers.map((n) => n.number).sort((a, b) => a - b) }));
  }

  async findFreeze(eventId: string): Promise<FreezeForAudit | null> {
    const freeze = await this.prisma.eventFreeze.findUnique({ where: { eventId } });
    return freeze
      ? {
          frozenAt: freeze.frozenAt, freezeAt: freeze.freezeAt, closeAt: freeze.closeAt, numbers: freeze.numbers,
          numbersSha256: freeze.numbersSha256, approvedOrdersCount: freeze.approvedOrdersCount,
          excludedOrdersCount: freeze.excludedOrdersCount, lateFreeze: freeze.lateFreeze,
        }
      : null;
  }

  async countApprovedParticipantsLive(eventId: string): Promise<number> {
    return this.prisma.order.count({ where: { eventId, status: "APROBADA" } });
  }

  async findDrawResult(eventId: string): Promise<DrawResultForAudit | null> {
    const draw = await this.prisma.eventDraw.findUnique({ where: { eventId } });
    if (!draw) return null;
    return {
      method: draw.method, status: draw.status, winningNumber: draw.winningNumber,
      blockNumber: draw.blockNumber === null ? null : draw.blockNumber.toString(), blockHash: draw.blockHash,
      sha256Hash: draw.sha256Hash, lotteryName: draw.lotteryName, officialUrl: draw.officialUrl, screenshotUrl: draw.screenshotUrl,
      winnerIndex: draw.winnerIndex, soldNumbersCount: draw.soldNumbersCount, blockTimestamp: draw.blockTimestamp,
      blockFinalized: draw.blockFinalized, crossChecked: draw.crossChecked,
    };
  }

  async findWinner(eventId: string): Promise<WinnerForAudit | null> {
    const draw = await this.prisma.eventDraw.findUnique({ where: { eventId }, select: { id: true } });
    if (!draw) return null;
    const winner = await this.prisma.eventDrawWinner.findFirst({
      where: { eventDrawId: draw.id },
      select: { id: true, order: { select: { publicName: true, quantity: true, numbers: { select: { number: true } } } } },
    });
    if (!winner) return null;
    return {
      eventDrawWinnerId: winner.id, publicName: winner.order.publicName, quantity: winner.order.quantity,
      numbers: winner.order.numbers.map((n) => n.number),
    };
  }

  async findPrizeDelivery(eventDrawWinnerId: string): Promise<PrizeDeliveryForAudit | null> {
    const delivery = await this.prisma.prizeDelivery.findUnique({ where: { eventDrawWinnerId } });
    if (!delivery) return null;
    return {
      destinationWallet: delivery.destinationWallet, deliveryTxHash: delivery.deliveryTxHash, deliveredAt: delivery.deliveredAt,
      verifiedOnChain: delivery.verifiedOnChain,
      verifiedBlockNumber: delivery.verifiedBlockNumber !== null ? delivery.verifiedBlockNumber.toString() : null,
      verifiedAmount: delivery.verifiedAmount !== null ? delivery.verifiedAmount.toString() : null,
    };
  }

  async listReceivingWallets(eventId: string): Promise<ReceivingWalletForAudit[]> {
    const wallets = await this.prisma.eventReceivingWallet.findMany({
      where: { eventId }, orderBy: { createdAt: "desc" },
      select: { address: true, label: true, isActive: true, createdAt: true, deactivatedAt: true },
    });
    return wallets;
  }

  async listPostponements(eventId: string) {
    return this.prisma.eventPostponement.findMany({
      where: { eventId }, orderBy: { createdAt: "asc" },
      select: { previousDate: true, newDate: true, reason: true, createdAt: true },
    });
  }
}
