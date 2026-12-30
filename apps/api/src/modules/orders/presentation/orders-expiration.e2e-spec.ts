import { Test } from "@nestjs/testing";
import { INestApplication } from "@nestjs/common";
import request from "supertest";
import { AppModule } from "../../../app.module";
import { PrismaService } from "../../../core/prisma/prisma.service";
import { ExpireOrdersUseCase } from "../application/expire-orders.use-case";

describe("Expiración real de reservas (e2e)", () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let expireOrders: ExpireOrdersUseCase;
  const createdCampaignIds: string[] = [];

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
    prisma = moduleRef.get(PrismaService);
    expireOrders = moduleRef.get(ExpireOrdersUseCase);
  });

  afterAll(async () => {
    await prisma.campaign.deleteMany({ where: { id: { in: createdCampaignIds } } }).catch(() => undefined);
    await app.close();
  });

  it("una orden RESERVADA vencida pasa a EXPIRADA tras el barrido, y el número vuelve a estar disponible", async () => {
    const campaign = await prisma.campaign.create({
      data: { name: `Campaña expiración ${Date.now()}`, description: "desc", currency: "USDT_BEP20", rules: "reglas", status: "ACTIVA" },
    });
    createdCampaignIds.push(campaign.id);
    const event = await prisma.event.create({
      data: {
        campaignId: campaign.id, name: "Evento expiración", prizeDescription: "100 USDT",
        eventDate: new Date(Date.now() + 30 * 24 * 3600 * 1000), selectionMethod: "BLOCKCHAIN",
        digitCount: 3, maxBuyersPerNumber: 1, numberPrice: 2, status: "ACTIVA",
      },
    });
    const order = await prisma.order.create({
      data: {
        eventId: event.id, publicName: "Ana", whatsapp: "+50688887777", quantity: 1, unitPrice: 2, totalValue: 2,
        currency: "USDT_BEP20", expiresAt: new Date(Date.now() - 60_000),
        numbers: { create: [{ eventId: event.id, number: 60 }] },
      },
    });

    const expiredCount = await expireOrders.execute(new Date());
    expect(expiredCount).toBeGreaterThanOrEqual(1);

    const updated = await prisma.order.findUnique({ where: { id: order.id } });
    expect(updated?.status).toBe("EXPIRADA");

    const numbersRes = await request(app.getHttpServer()).get(`/public/events/${event.id}/numbers`);
    expect(numbersRes.status).toBe(200);
    expect(numbersRes.body).not.toContain(60);
  });
});
