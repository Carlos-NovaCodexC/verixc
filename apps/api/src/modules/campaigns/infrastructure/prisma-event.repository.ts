import { Inject, Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../../../core/prisma/prisma.service";
import { Event, NewEvent, UpdatableEventFields } from "../domain/event";
import { EventRepository } from "../domain/event.repository";

@Injectable()
export class PrismaEventRepository implements EventRepository {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async create(input: NewEvent): Promise<Event> {
    return this.prisma.event.create({ data: input }) as unknown as Promise<Event>;
  }

  async findById(id: string): Promise<Event | null> {
    return this.prisma.event.findUnique({ where: { id } }) as unknown as Promise<Event | null>;
  }

  async listByCampaign(campaignId: string): Promise<Event[]> {
    return this.prisma.event.findMany({
      where: { campaignId },
      orderBy: { createdAt: "asc" },
    }) as unknown as Promise<Event[]>;
  }

  async update(id: string, patch: Partial<UpdatableEventFields>): Promise<Event> {
    const data: Prisma.EventUpdateInput = patch;
    return this.prisma.event.update({ where: { id }, data }) as unknown as Promise<Event>;
  }

  async delete(id: string): Promise<void> {
    await this.prisma.event.delete({ where: { id } });
  }
}
