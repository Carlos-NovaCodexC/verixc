import { PrismaService } from "../../../core/prisma/prisma.service";
import { PrismaCampaignRepository } from "./prisma-campaign.repository";
import { PrismaEventRepository } from "./prisma-event.repository";

describe("PrismaEventRepository (integración)", () => {
  let prisma: PrismaService;
  let repository: PrismaEventRepository;
  let campaignId: string;
  let eventId: string;

  beforeAll(async () => {
    prisma = new PrismaService();
    await prisma.$connect();
    repository = new PrismaEventRepository(prisma);
    const campaignRepository = new PrismaCampaignRepository(prisma);
    const campaign = await campaignRepository.create({
      name: "Campaña para eventos", description: "desc", currency: "USDT_BEP20", rules: "reglas",
    });
    campaignId = campaign.id;
  });

  afterAll(async () => {
    await prisma.campaign.delete({ where: { id: campaignId } }).catch(() => undefined);
    await prisma.$disconnect();
  });

  it("crea, encuentra por id, lista por campaña, y actualiza", async () => {
    const created = await repository.create({
      campaignId,
      name: "Evento 1",
      prizeDescription: "100 USDT",
      eventDate: new Date("2026-12-01T20:00:00Z"),
      selectionMethod: "BLOCKCHAIN",
      digitCount: 3,
      maxBuyersPerNumber: 5,
      numberPrice: 2,
      salesCutoffMinutes: 120,
      lotteryName: null,
    });
    eventId = created.id;
    expect(created.status).toBe("BORRADOR");

    expect((await repository.findById(eventId))?.id).toBe(eventId);

    const events = await repository.listByCampaign(campaignId);
    expect(events.some((e) => e.id === eventId)).toBe(true);

    const updated = await repository.update(eventId, { status: "ACTIVA" });
    expect(updated.status).toBe("ACTIVA");
  });

  it("updateReceivingWalletAddress actualiza solo ese campo", async () => {
    const updated = await repository.updateReceivingWalletAddress(eventId, "0xNuevaWallet00000000000000000000000000");
    expect(updated.receivingWalletAddress).toBe("0xNuevaWallet00000000000000000000000000");
  });

  it("findDueForBlockchainDraw devuelve eventos ACTIVA + BLOCKCHAIN con eventDate ya pasada, y excluye los demás", async () => {
    const due = await prisma.event.create({
      data: {
        campaignId, name: `Due ${Date.now()}`, prizeDescription: "100 USDT",
        eventDate: new Date(Date.now() - 60_000), selectionMethod: "BLOCKCHAIN",
        digitCount: 2, maxBuyersPerNumber: 1, numberPrice: 1, status: "ACTIVA",
        receivingWalletAddress: "0xWallet0000000000000000000000000000000",
      },
    });
    const notYetDue = await prisma.event.create({
      data: {
        campaignId, name: `NotYetDue ${Date.now()}`, prizeDescription: "100 USDT",
        eventDate: new Date(Date.now() + 60 * 60_000), selectionMethod: "BLOCKCHAIN",
        digitCount: 2, maxBuyersPerNumber: 1, numberPrice: 1, status: "ACTIVA",
        receivingWalletAddress: "0xWallet0000000000000000000000000000000",
      },
    });
    const lottery = await prisma.event.create({
      data: {
        campaignId, name: `Lottery ${Date.now()}`, prizeDescription: "100 USDT",
        eventDate: new Date(Date.now() - 60_000), selectionMethod: "LOTTERY",
        digitCount: 2, maxBuyersPerNumber: 1, numberPrice: 1, status: "ACTIVA",
      },
    });
    const notActive = await prisma.event.create({
      data: {
        campaignId, name: `NotActive ${Date.now()}`, prizeDescription: "100 USDT",
        eventDate: new Date(Date.now() - 60_000), selectionMethod: "BLOCKCHAIN",
        digitCount: 2, maxBuyersPerNumber: 1, numberPrice: 1, status: "BORRADOR",
      },
    });

    const due2 = await repository.findDueForBlockchainDraw(new Date());
    const dueIds = due2.map((e) => e.id);

    expect(dueIds).toContain(due.id);
    expect(dueIds).not.toContain(notYetDue.id);
    expect(dueIds).not.toContain(lottery.id);
    expect(dueIds).not.toContain(notActive.id);
  });
});
