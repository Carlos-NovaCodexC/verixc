import { Inject, Injectable, Optional } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../../../core/prisma/prisma.service";
import { pickPayableAmount } from "../../payments/domain/payable-amount";
import { Order, OrderLookupResult, OrderStatus, OrderWithNumbers } from "../domain/order";
import { OrderExportRow } from "../domain/orders-csv";
import { OrderNumberRow, OrderRepository, ReserveOrderInput, ReserveOrderResult } from "../domain/order.repository";

// Restringido exactamente a los campos del dominio Order (domain/order.ts).
// Módulo 4 (Tarea 3) agregó columnas de pago a la tabla Order a propósito
// SIN incorporarlas al dominio de orders — un `include`/`findMany` sin
// `select` explícito igual las trae todas, y toDomainOrder() hacía un
// spread crudo de la fila completa. Una vez que paymentBlockNumber queda
// seteado (cualquier pago validado on-chain), esa fuga rompía
// JSON.stringify con un TypeError real de BigInt en GET /orders/:accessToken
// y en el listado de órdenes del panel admin — hallazgo del checkpoint
// manual de BSC Testnet, no un caso hipotético.
const ORDER_SELECT = {
  id: true, accessToken: true, eventId: true, publicName: true, whatsapp: true,
  telegram: true, quantity: true, unitPrice: true, totalValue: true, payableAmount: true, excessAmount: true,
  currency: true, status: true, expiresAt: true, ip: true, userAgent: true,
  createdAt: true, updatedAt: true,
} as const;

// Prisma serializa columnas Decimal como instancias de Decimal.js, cuyo
// toJSON() produce un string (no un number) al pasar por JSON.stringify —
// sin esta conversión explícita, unitPrice/totalValue llegan al frontend
// como "2"/"4" en vez de 2/4, rompiendo cualquier .toFixed() aguas abajo.
function toDomainOrder<T extends { unitPrice: unknown; totalValue: unknown; payableAmount: unknown; excessAmount: unknown }>(
  raw: T,
): Omit<T, "payableAmount" | "excessAmount"> & { unitPrice: number; totalValue: number; payableAmount: number | null; excessAmount: string | null } {
  return {
    ...raw,
    unitPrice: Number(raw.unitPrice),
    totalValue: Number(raw.totalValue),
    payableAmount: raw.payableAmount === null || raw.payableAmount === undefined ? null : Number(raw.payableAmount),
    excessAmount: raw.excessAmount === null || raw.excessAmount === undefined ? null : String(raw.excessAmount),
  };
}

function payableCooldownMs(): number {
  const hours = Number(process.env.PAYABLE_AMOUNT_COOLDOWN_HOURS);
  return (Number.isFinite(hours) && hours > 0 ? hours : 24) * 3600_000;
}

@Injectable()
export class PrismaOrderRepository implements OrderRepository {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    // Inyectable solo para las pruebas (elige la firma de forma determinista).
    @Optional() private readonly random: () => number = Math.random,
  ) {}

  async reserveOrder(input: ReserveOrderInput): Promise<ReserveOrderResult> {
    const sortedNumbers = [...new Set(input.numbers)].sort((a, b) => a - b);

    return this.prisma.$transaction(async (tx) => {
      // Orden determinístico de adquisición — evita deadlocks entre dos órdenes
      // que pidan conjuntos de números solapados en distinto orden.
      for (const number of sortedNumbers) {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`${input.eventId}:${number}`}, 0))`;
      }

      const counts = await tx.orderNumber.groupBy({
        by: ["number"],
        where: {
          eventId: input.eventId,
          number: { in: sortedNumbers },
          order: {
            OR: [
              { status: { in: ["PAGO_EN_VERIFICACION", "APROBADA", "REQUIERE_REVISION"] } },
              { status: "RESERVADA", expiresAt: { gt: new Date() } },
            ],
          },
        },
        _count: true,
      });

      const exhausted = sortedNumbers.filter(
        (n) => (counts.find((c) => c.number === n)?._count ?? 0) >= input.maxBuyersPerNumber,
      );
      if (exhausted.length > 0) {
        return { status: "unavailable", numbers: exhausted };
      }

      const totalValue = input.unitPrice * sortedNumbers.length;
      const payableAmount = await this.assignPayableAmount(tx, input.eventId, input.currency, totalValue);
      if (payableAmount === "exhausted") return { status: "busy" } as unknown as ReserveOrderResult;

      const order = await tx.order.create({
        data: {
          payableAmount,
          eventId: input.eventId,
          publicName: input.publicName,
          whatsapp: input.whatsapp,
          telegram: input.telegram,
          quantity: sortedNumbers.length,
          unitPrice: input.unitPrice,
          totalValue: input.unitPrice * sortedNumbers.length,
          currency: input.currency,
          expiresAt: input.expiresAt,
          ip: input.ip,
          userAgent: input.userAgent,
          numbers: { create: sortedNumbers.map((number) => ({ eventId: input.eventId, number })) },
        },
        select: { ...ORDER_SELECT, numbers: { select: { number: true } } },
      });

      return { status: "created", order: toDomainOrder(order) } as unknown as ReserveOrderResult;
    });
  }

  /**
   * Monto único a pagar: total + firma que ninguna otra orden ABIERTA (misma wallet receptora y token, de cualquier
   * campaña) tiene. Se bloquea por wallet+token para que reservas simultáneas no se pisen. Al cerrarse la orden
   * (expirada, cancelada, aprobada, etc.) su monto vuelve a quedar libre.
   */
  private async assignPayableAmount(
    tx: Prisma.TransactionClient, eventId: string, currency: string, totalValue: number,
  ): Promise<string | null | "exhausted"> {
    const event = await tx.event.findUniqueOrThrow({ where: { id: eventId }, select: { receivingWalletAddress: true } });
    const wallet = event.receivingWalletAddress?.toLowerCase();
    if (!wallet) return null;

    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`payable:${wallet}:${currency}`}, 0))`;
    const open = await tx.order.findMany({
      where: {
        currency: currency as never,
        payableAmount: { not: null },
        event: { receivingWalletAddress: { equals: wallet, mode: "insensitive" } },
        // Abiertas, o cerradas hace menos del enfriamiento: un pago tardío de una reserva vencida no debe poder
        // confundirse con una orden nueva que recibió el mismo monto.
        OR: [
          { status: "PAGO_EN_VERIFICACION" },
          { expiresAt: { gt: new Date(Date.now() - payableCooldownMs()) } },
        ],
      },
      select: { payableAmount: true },
    });
    const taken = new Set(open.map((o) => (o.payableAmount as Prisma.Decimal).toFixed(4)));
    return pickPayableAmount(String(totalValue), taken, this.random) ?? "exhausted";
  }

  async findById(id: string): Promise<OrderWithNumbers | null> {
    const order = await this.prisma.order.findUnique({
      where: { id },
      select: { ...ORDER_SELECT, numbers: { select: { number: true } } },
    });
    return order ? (toDomainOrder(order) as unknown as OrderWithNumbers) : null;
  }

  async findByAccessToken(accessToken: string): Promise<OrderWithNumbers | null> {
    const order = await this.prisma.order.findUnique({
      where: { accessToken },
      select: { ...ORDER_SELECT, numbers: { select: { number: true } } },
    });
    return order ? (toDomainOrder(order) as unknown as OrderWithNumbers) : null;
  }

  async listByEvent(eventId: string): Promise<Order[]> {
    const orders = await this.prisma.order.findMany({
      where: { eventId },
      orderBy: { createdAt: "desc" },
      select: ORDER_SELECT,
    });
    return orders.map((o) => toDomainOrder(o)) as unknown as Order[];
  }

  async existsByEvent(eventId: string): Promise<boolean> {
    const order = await this.prisma.order.findFirst({ where: { eventId }, select: { id: true } });
    return order !== null;
  }

  async existsApprovedByEvent(eventId: string): Promise<boolean> {
    const order = await this.prisma.order.findFirst({ where: { eventId, status: "APROBADA" }, select: { id: true } });
    return order !== null;
  }

  async findApprovedByEventAndNumber(eventId: string, number: number): Promise<Order[]> {
    const rows = await this.prisma.orderNumber.findMany({
      where: { eventId, number, order: { status: "APROBADA" } },
      select: { order: { select: ORDER_SELECT } },
    });
    return rows.map((r) => toDomainOrder(r.order)) as unknown as Order[];
  }

  async updateStatus(id: string, status: OrderStatus): Promise<Order> {
    const order = await this.prisma.order.update({ where: { id }, data: { status }, select: ORDER_SELECT });
    return toDomainOrder(order) as unknown as Order;
  }

  async listNumbersByEvent(eventId: string): Promise<OrderNumberRow[]> {
    const rows = await this.prisma.orderNumber.findMany({
      where: { eventId },
      include: { order: { select: { status: true, expiresAt: true } } },
    });
    return rows.map((r) => ({
      number: r.number,
      orderStatus: r.order.status as OrderStatus,
      orderExpiresAt: r.order.expiresAt,
    }));
  }

  async listForExport(eventId: string): Promise<OrderExportRow[]> {
    const rows = await this.prisma.order.findMany({
      where: { eventId }, orderBy: { createdAt: "asc" },
      select: {
        id: true, createdAt: true, publicName: true, whatsapp: true, telegram: true, status: true, totalValue: true,
        payableAmount: true, currency: true, paymentTxHash: true, numbers: { select: { number: true }, orderBy: { number: "asc" } },
      },
    });
    return rows.map((r) => ({
      orderId: r.id, createdAt: r.createdAt, publicName: r.publicName, whatsapp: r.whatsapp, telegram: r.telegram, status: r.status,
      numbers: r.numbers.map((n) => n.number), totalValue: Number(r.totalValue),
      payableAmount: r.payableAmount === null ? null : Number(r.payableAmount), currency: r.currency, paymentTxHash: r.paymentTxHash,
    }));
  }

  async findByContactAndHashTail(whatsappDigits: string, hashTail: string): Promise<OrderLookupResult[]> {
    const matches = await this.prisma.$queryRaw<{ id: string }[]>`
      SELECT "id" FROM "Order"
      WHERE regexp_replace("whatsapp", '[^0-9]', '', 'g') = ${whatsappDigits}
        AND "paymentTxHash" IS NOT NULL
        AND lower(right("paymentTxHash", 6)) = ${hashTail}
      ORDER BY "createdAt" DESC LIMIT 20`;
    if (matches.length === 0) return [];

    const orders = await this.prisma.order.findMany({
      where: { id: { in: matches.map((m) => m.id) } },
      orderBy: { createdAt: "desc" },
      select: {
        accessToken: true, publicName: true, status: true, totalValue: true, currency: true, createdAt: true, id: true,
        numbers: { select: { number: true }, orderBy: { number: "asc" } },
        event: { select: { name: true, status: true, campaign: { select: { name: true } } } },
      },
    });
    const winners = await this.prisma.eventDrawWinner.findMany({ where: { orderId: { in: orders.map((o) => o.id) } }, select: { orderId: true } });
    const winnerIds = new Set(winners.map((w) => w.orderId));

    return orders.map((o) => ({
      accessToken: o.accessToken, publicName: o.publicName, eventName: o.event.name, campaignName: o.event.campaign.name,
      status: o.status as OrderStatus, numbers: o.numbers.map((n) => n.number), totalValue: Number(o.totalValue),
      currency: o.currency as OrderLookupResult["currency"], createdAt: o.createdAt,
      outcome: o.event.status === "FINALIZADA" && o.status === "APROBADA" ? (winnerIds.has(o.id) ? "GANADOR" : "NO_GANADOR") : null,
    }));
  }

  async findExpiredReserved(now: Date): Promise<Order[]> {
    const orders = await this.prisma.order.findMany({
      where: { status: "RESERVADA", expiresAt: { lt: now } },
      select: ORDER_SELECT,
    });
    return orders.map((o) => toDomainOrder(o)) as unknown as Order[];
  }
}
