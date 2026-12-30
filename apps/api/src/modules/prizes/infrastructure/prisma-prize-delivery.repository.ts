import { Inject, Injectable } from "@nestjs/common";
import { PrismaService } from "../../../core/prisma/prisma.service";
import { NewPrizeDelivery, PrizeDelivery } from "../domain/prize-delivery";
import { PrizeDeliveryRepository } from "../domain/prize-delivery.repository";

@Injectable()
export class PrismaPrizeDeliveryRepository implements PrizeDeliveryRepository {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async findByEventDrawWinnerId(eventDrawWinnerId: string): Promise<PrizeDelivery | null> {
    return this.prisma.prizeDelivery.findUnique({ where: { eventDrawWinnerId } });
  }

  async findByTxHash(deliveryTxHash: string): Promise<PrizeDelivery | null> {
    return this.prisma.prizeDelivery.findUnique({ where: { deliveryTxHash } });
  }

  async create(input: NewPrizeDelivery): Promise<PrizeDelivery> {
    return this.prisma.prizeDelivery.create({ data: { ...input, verifiedOnChain: true } });
  }
}
