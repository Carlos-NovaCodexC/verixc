import { Inject, Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../../../core/prisma/prisma.service";
import {
  Campaign,
  CampaignCurrency,
  CampaignStatus,
  CampaignSummary,
  NewCampaign,
  UpdatableCampaignFields,
} from "../domain/campaign";
import { CampaignRepository } from "../domain/campaign.repository";

@Injectable()
export class PrismaCampaignRepository implements CampaignRepository {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async create(input: NewCampaign): Promise<Campaign> {
    return this.prisma.campaign.create({ data: input }) as unknown as Promise<Campaign>;
  }

  async findById(id: string): Promise<Campaign | null> {
    return this.prisma.campaign.findUnique({ where: { id } }) as unknown as Promise<Campaign | null>;
  }

  async listWithEventCount(): Promise<CampaignSummary[]> {
    const campaigns = await this.prisma.campaign.findMany({
      orderBy: { createdAt: "desc" },
      include: { _count: { select: { events: true } } },
    });
    return campaigns.map((c) => ({
      id: c.id,
      name: c.name,
      status: c.status as CampaignStatus,
      currency: c.currency as CampaignCurrency,
      eventCount: c._count.events,
    }));
  }

  async update(id: string, patch: Partial<UpdatableCampaignFields>): Promise<Campaign> {
    const data: Prisma.CampaignUpdateInput = patch;
    return this.prisma.campaign.update({ where: { id }, data }) as unknown as Promise<Campaign>;
  }

  async delete(id: string): Promise<void> {
    await this.prisma.campaign.delete({ where: { id } });
  }
}
