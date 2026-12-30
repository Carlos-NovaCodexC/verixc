import { Inject, Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../../../core/prisma/prisma.service";
import { Event, NewEvent, UpdatableEventFields } from "../domain/event";
import { EventRepository } from "../domain/event.repository";

// Prisma serializa columnas Decimal como instancias de Decimal.js, cuyo
// toJSON() produce un string (no un number) al pasar por JSON.stringify —
// sin esta conversión explícita, numberPrice llega al frontend como "2" en
// vez de 2, rompiendo cualquier .toFixed()/aritmética aguas abajo.
// prizeAmount se mantiene como string decimal exacto (Decimal(30,18)): un float perdería precisión.
function toDomainEvent<T extends { numberPrice: unknown; prizeAmount: unknown }>(
  raw: T,
): T & { numberPrice: number; prizeAmount: string | null } {
  return {
    ...raw,
    numberPrice: Number(raw.numberPrice),
    prizeAmount: raw.prizeAmount === null || raw.prizeAmount === undefined ? null : String(raw.prizeAmount),
  };
}

@Injectable()
export class PrismaEventRepository implements EventRepository {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async create(input: NewEvent): Promise<Event> {
    const event = await this.prisma.event.create({ data: input });
    return toDomainEvent(event) as unknown as Event;
  }

  async findById(id: string): Promise<Event | null> {
    const event = await this.prisma.event.findUnique({ where: { id } });
    return event ? (toDomainEvent(event) as unknown as Event) : null;
  }

  async listByCampaign(campaignId: string): Promise<Event[]> {
    const events = await this.prisma.event.findMany({
      where: { campaignId },
      orderBy: { createdAt: "asc" },
    });
    return events.map((e) => toDomainEvent(e)) as unknown as Event[];
  }

  async update(id: string, patch: Partial<UpdatableEventFields>): Promise<Event> {
    const data: Prisma.EventUpdateInput = patch;
    const event = await this.prisma.event.update({ where: { id }, data });
    return toDomainEvent(event) as unknown as Event;
  }

  async findDueForBlockchainDraw(now: Date): Promise<Event[]> {
    const events = await this.prisma.event.findMany({
      where: { status: "ACTIVA", selectionMethod: "BLOCKCHAIN", eventDate: { lte: now } },
    });
    return events.map((e) => toDomainEvent(e)) as unknown as Event[];
  }

  async delete(id: string): Promise<void> {
    await this.prisma.event.delete({ where: { id } });
  }
}
