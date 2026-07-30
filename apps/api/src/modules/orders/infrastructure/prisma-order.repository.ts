import { Inject, Injectable } from "@nestjs/common";
import { PrismaService } from "../../../core/prisma/prisma.service";
import { Order, OrderStatus, OrderWithNumbers } from "../domain/order";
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
  telegram: true, email: true, quantity: true, unitPrice: true, totalValue: true,
  currency: true, status: true, expiresAt: true, ip: true, userAgent: true,
  createdAt: true, updatedAt: true,
} as const;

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
        select: { ...ORDER_SELECT, numbers: { select: { number: true } } },
      });

      return { status: "created", order: toDomainOrder(order) } as unknown as ReserveOrderResult;
    });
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

  async findExpiredReserved(now: Date): Promise<Order[]> {
    const orders = await this.prisma.order.findMany({
      where: { status: "RESERVADA", expiresAt: { lt: now } },
      select: ORDER_SELECT,
    });
    return orders.map((o) => toDomainOrder(o)) as unknown as Order[];
  }
}
