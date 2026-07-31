import { PrismaClient } from "@prisma/client";
import { PrismaService } from "../../../core/prisma/prisma.service";
import { PrismaRecentWinnersRepository } from "./prisma-recent-winners.repository";

const prisma = new PrismaClient();
const repository = new PrismaRecentWinnersRepository(prisma as unknown as PrismaService);
const createdCampaignIds: string[] = [];

async function seedWinner(offsetMs: number, withDelivery: boolean) {
  const campaign = await prisma.campaign.create({
    data: { name: `Campaña recent-winners ${Date.now()}-${offsetMs}`, description: "desc", currency: "USDT_BEP20", rules: "reglas" },
  });
  createdCampaignIds.push(campaign.id);
  const event = await prisma.event.create({
    data: {
      campaignId: campaign.id, name: "Evento recent-winners", prizeDescription: "50 USDT",
      eventDate: new Date(Date.now() - 60_000), selectionMethod: "BLOCKCHAIN", digitCount: 2,
      maxBuyersPerNumber: 1, numberPrice: 1, status: "FINALIZADA",
    },
  });
  const order = await prisma.order.create({
    data: {
      eventId: event.id, publicName: "Ganador Reciente", whatsapp: "+50688880001", quantity: 1, unitPrice: 1, totalValue: 1,
      currency: "USDT_BEP20", status: "APROBADA", expiresAt: new Date(Date.now() + 60_000),
      numbers: { create: [{ eventId: event.id, number: 5 }] },
    },
  });
  const draw = await prisma.eventDraw.create({
    data: { eventId: event.id, method: "BLOCKCHAIN", status: "COMPLETADO", winningNumber: "05" },
  });
  const winner = await prisma.eventDrawWinner.create({
    data: { eventDrawId: draw.id, orderId: order.id, createdAt: new Date(Date.now() - offsetMs) },
  });
  if (withDelivery) {
    await prisma.prizeDelivery.create({
      data: {
        eventDrawWinnerId: winner.id, destinationWallet: "0x1111111111111111111111111111111111111111",
        deliveryTxHash: `0xdelivery${offsetMs}`, deliveredAt: new Date(), registeredByUserId: "seed-user",
      },
    });
  }
  return { campaignId: campaign.id, eventId: event.id, winnerId: winner.id };
}

afterAll(async () => {
  const events = await prisma.event.findMany({ where: { campaignId: { in: createdCampaignIds } }, select: { id: true } });
  const eventIds = events.map((e) => e.id);
  const draws = await prisma.eventDraw.findMany({ where: { eventId: { in: eventIds } }, select: { id: true } });
  await prisma.eventDrawWinner.deleteMany({ where: { eventDrawId: { in: draws.map((d) => d.id) } } }).catch(() => undefined);
  await prisma.order.deleteMany({ where: { eventId: { in: eventIds } } }).catch(() => undefined);
  await prisma.campaign.deleteMany({ where: { id: { in: createdCampaignIds } } }).catch(() => undefined);
  await prisma.$disconnect();
});

describe("PrismaRecentWinnersRepository", () => {
  it("devuelve los ganadores ordenados del más reciente al más antiguo, respetando el límite", async () => {
    const older = await seedWinner(120_000, false);
    const newer = await seedWinner(1_000, true);

    const result = await repository.listRecent(1);

    expect(result).toHaveLength(1);
    expect(result[0].eventDrawWinnerId).toBe(newer.winnerId);
    expect(result[0].publicName).toBe("Ganador Reciente");
    expect(result[0].numbers).toEqual([5]);
    expect(result[0].delivery).toEqual(
      expect.objectContaining({ destinationWallet: "0x1111111111111111111111111111111111111111" }),
    );
    void older;
  });

  it("nunca expone whatsapp/telegram/email del ganador", async () => {
    await seedWinner(500, false);
    const result = await repository.listRecent(5);
    expect(JSON.stringify(result)).not.toContain("+50688880001");
  });
});
