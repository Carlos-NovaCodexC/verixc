import { PrismaService } from "../../../core/prisma/prisma.service";
import { PrismaCampaignRepository } from "./prisma-campaign.repository";

describe("PrismaCampaignRepository (integración)", () => {
  let prisma: PrismaService;
  let repository: PrismaCampaignRepository;
  let campaignId: string;

  beforeAll(async () => {
    prisma = new PrismaService();
    await prisma.$connect();
    repository = new PrismaCampaignRepository(prisma);
  });

  afterAll(async () => {
    if (campaignId) await prisma.campaign.delete({ where: { id: campaignId } }).catch(() => undefined);
    await prisma.$disconnect();
  });

  it("crea, encuentra por id, lista con conteo de eventos, y actualiza", async () => {
    const created = await repository.create({
      name: "Festival Cripto 5000 USDT",
      description: "Campaña de prueba",
      currency: "USDT_BEP20",
      rules: "Reglas de prueba",
    });
    campaignId = created.id;
    expect(created.status).toBe("BORRADOR");
    expect(created.imageUrl).toBeNull();

    expect((await repository.findById(campaignId))?.id).toBe(campaignId);

    const summaries = await repository.listWithEventCount();
    const summary = summaries.find((c) => c.id === campaignId);
    expect(summary?.eventCount).toBe(0);

    const updated = await repository.update(campaignId, { status: "ACTIVA" });
    expect(updated.status).toBe("ACTIVA");
  });
});
