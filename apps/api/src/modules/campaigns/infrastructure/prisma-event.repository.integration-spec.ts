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
});
