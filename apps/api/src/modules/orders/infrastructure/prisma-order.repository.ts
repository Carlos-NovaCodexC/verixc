import { Inject, Injectable } from "@nestjs/common";
import { PrismaService } from "../../../core/prisma/prisma.service";
import { Order, OrderStatus, OrderWithNumbers } from "../domain/order";
import { OrderNumberRow } from "../domain/order.repository";

@Injectable()
export class PrismaOrderRepository {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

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
