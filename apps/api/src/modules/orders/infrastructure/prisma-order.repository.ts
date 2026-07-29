import { Inject, Injectable } from "@nestjs/common";
import { PrismaService } from "../../../core/prisma/prisma.service";
import { Order, OrderStatus, OrderWithNumbers } from "../domain/order";
import { OrderNumberRow, OrderRepository, ReserveOrderInput, ReserveOrderResult } from "../domain/order.repository";

// Prisma serializa columnas Decimal como instancias de Decimal.js, cuyo
// toJSON() produce un string (no un number) al pasar por JSON.stringify —
// sin esta conversión explícita, unitPrice/totalValue llegan al frontend
// como "2"/"4" en vez de 2/4, rompiendo cualquier .toFixed() aguas abajo.
function toDomainOrder<T extends { unitPrice: unknown; totalValue: unknown }>(
  raw: T,
): T & { unitPrice: number; totalValue: number } {
  return { ...raw, unitPrice: Number(raw.unitPrice), totalValue: Number(raw.totalValue) };
}

@Injectable()
export class PrismaOrderRepository implements OrderRepository {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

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

      const order = await tx.order.create({
        data: {
          eventId: input.eventId,
          publicName: input.publicName,
          whatsapp: input.whatsapp,
          telegram: input.telegram,
          email: input.email,
          quantity: sortedNumbers.length,
          unitPrice: input.unitPrice,
          totalValue: input.unitPrice * sortedNumbers.length,
          currency: input.currency,
          expiresAt: input.expiresAt,
          ip: input.ip,
          userAgent: input.userAgent,
          numbers: { create: sortedNumbers.map((number) => ({ eventId: input.eventId, number })) },
        },
        include: { numbers: { select: { number: true } } },
      });

      return { status: "created", order: toDomainOrder(order) } as unknown as ReserveOrderResult;
    });
  }

  async findById(id: string): Promise<OrderWithNumbers | null> {
    const order = await this.prisma.order.findUnique({
      where: { id },
      include: { numbers: { select: { number: true } } },
    });
    return order ? (toDomainOrder(order) as unknown as OrderWithNumbers) : null;
  }

  async findByAccessToken(accessToken: string): Promise<OrderWithNumbers | null> {
    const order = await this.prisma.order.findUnique({
      where: { accessToken },
      include: { numbers: { select: { number: true } } },
    });
    return order ? (toDomainOrder(order) as unknown as OrderWithNumbers) : null;
  }

  async listByEvent(eventId: string): Promise<Order[]> {
    const orders = await this.prisma.order.findMany({
      where: { eventId },
      orderBy: { createdAt: "desc" },
    });
    return orders.map((o) => toDomainOrder(o)) as unknown as Order[];
  }

  async updateStatus(id: string, status: OrderStatus): Promise<Order> {
    const order = await this.prisma.order.update({ where: { id }, data: { status } });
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

  async findExpiredReserved(now: Date): Promise<Order[]> {
    const orders = await this.prisma.order.findMany({
      where: { status: "RESERVADA", expiresAt: { lt: now } },
    });
    return orders.map((o) => toDomainOrder(o)) as unknown as Order[];
  }
}
