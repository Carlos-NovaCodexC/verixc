import { Inject, Injectable } from "@nestjs/common";
import { PrismaService } from "../../../core/prisma/prisma.service";
import { NewSupportChannel, SupportChannel } from "../domain/support-channel";
import { SupportChannelRepository } from "../domain/support-channel.repository";

@Injectable()
export class PrismaSupportChannelRepository implements SupportChannelRepository {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async create(input: NewSupportChannel): Promise<SupportChannel> {
    return this.prisma.supportChannel.create({ data: input });
  }

  async findById(id: string): Promise<SupportChannel | null> {
    return this.prisma.supportChannel.findUnique({ where: { id } });
  }

  async list(): Promise<SupportChannel[]> {
    return this.prisma.supportChannel.findMany({ orderBy: { createdAt: "desc" } });
  }

  async updateHandle(id: string, handle: string): Promise<SupportChannel> {
    return this.prisma.supportChannel.update({ where: { id }, data: { handle } });
  }

  async activate(id: string): Promise<SupportChannel> {
    return this.prisma.$transaction(async (tx) => {
      await tx.supportChannel.updateMany({ where: { isActive: true }, data: { isActive: false } });
      return tx.supportChannel.update({ where: { id }, data: { isActive: true } });
    });
  }

  async deactivate(id: string): Promise<SupportChannel> {
    return this.prisma.supportChannel.update({ where: { id }, data: { isActive: false } });
  }

  async delete(id: string): Promise<void> {
    await this.prisma.supportChannel.delete({ where: { id } });
  }

  async findActive(): Promise<SupportChannel | null> {
    return this.prisma.supportChannel.findFirst({ where: { isActive: true } });
  }
}
