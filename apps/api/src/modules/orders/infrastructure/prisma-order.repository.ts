import { Inject, Injectable } from "@nestjs/common";
import { PrismaService } from "../../../core/prisma/prisma.service";
import { Order, OrderStatus, OrderWithNumbers } from "../domain/order";
import { OrderNumberRow, OrderRepository, ReserveOrderInput, ReserveOrderResult } from "../domain/order.repository";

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

      return { status: "created", order } as unknown as ReserveOrderResult;
    });
  }

  async findById(id: string): Promise<OrderWithNumbers | null> {
    return this.prisma.order.findUnique({
      where: { id },
      include: { numbers: { select: { number: true } } },
    }) as unknown as Promise<OrderWithNumbers | null>;
  }

  async findByAccessToken(accessToken: string): Promise<OrderWithNumbers | null> {
    return this.prisma.order.findUnique({
      where: { accessToken },
      include: { numbers: { select: { number: true } } },
    }) as unknown as Promise<OrderWithNumbers | null>;
  }

  async listByEvent(eventId: string): Promise<Order[]> {
    return this.prisma.order.findMany({
      where: { eventId },
      orderBy: { createdAt: "desc" },
    }) as unknown as Promise<Order[]>;
  }

  async updateStatus(id: string, status: OrderStatus): Promise<Order> {
    return this.prisma.order.update({ where: { id }, data: { status } }) as unknown as Promise<Order>;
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
    return this.prisma.order.findMany({
      where: { status: "RESERVADA", expiresAt: { lt: now } },
    }) as unknown as Promise<Order[]>;
  }
}
