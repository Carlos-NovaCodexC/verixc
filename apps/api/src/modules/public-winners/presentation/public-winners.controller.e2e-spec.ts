import { Test } from "@nestjs/testing";
import { INestApplication, ValidationPipe } from "@nestjs/common";
import request from "supertest";
import { AppModule } from "../../../app.module";
import { PrismaService } from "../../../core/prisma/prisma.service";

describe("PublicWinnersController — GET /public/winners/recent (e2e)", () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const createdCampaignIds: string[] = [];

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    await app.init();
    prisma = moduleRef.get(PrismaService);
  });

  afterAll(async () => {
    const events = await prisma.event.findMany({ where: { campaignId: { in: createdCampaignIds } }, select: { id: true } });
    const eventIds = events.map((e) => e.id);
    const draws = await prisma.eventDraw.findMany({ where: { eventId: { in: eventIds } }, select: { id: true } });
    await prisma.eventDrawWinner.deleteMany({ where: { eventDrawId: { in: draws.map((d) => d.id) } } }).catch(() => undefined);
    await prisma.order.deleteMany({ where: { eventId: { in: eventIds } } }).catch(() => undefined);
    await prisma.campaign.deleteMany({ where: { id: { in: createdCampaignIds } } }).catch(() => undefined);
    await app.close();
  });

  it("flujo real: devuelve el ganador recién sembrado, sin exponer whatsapp", async () => {
    const campaign = await prisma.campaign.create({
      data: { name: `Campaña winners e2e ${Date.now()}`, description: "desc", currency: "USDT_BEP20", rules: "reglas" },
    });
    createdCampaignIds.push(campaign.id);
    const event = await prisma.event.create({
      data: {
        campaignId: campaign.id, name: "Evento winners e2e", prizeDescription: "200 USDT",
        eventDate: new Date(Date.now() - 60_000), selectionMethod: "BLOCKCHAIN", digitCount: 2,
        maxBuyersPerNumber: 1, numberPrice: 1, status: "FINALIZADA",
      },
    });
    const order = await prisma.order.create({
      data: {
        eventId: event.id, publicName: "Winner E2E", whatsapp: "+50688889999", quantity: 1, unitPrice: 1, totalValue: 1,
        currency: "USDT_BEP20", status: "APROBADA", expiresAt: new Date(Date.now() + 60_000),
        numbers: { create: [{ eventId: event.id, number: 9 }] },
      },
    });
    const draw = await prisma.eventDraw.create({ data: { eventId: event.id, method: "BLOCKCHAIN", status: "COMPLETADO", winningNumber: "09" } });
    await prisma.eventDrawWinner.create({ data: { eventDrawId: draw.id, orderId: order.id } });

    const res = await request(app.getHttpServer()).get("/public/winners/recent");

    expect(res.status).toBe(200);
    const found = res.body.find((w: { eventId: string }) => w.eventId === event.id);
    expect(found).toBeDefined();
    expect(found.publicName).toBe("Winner E2E");
    expect(found.numbers).toEqual([9]);
    expect(found.delivery).toBeNull();
    expect(JSON.stringify(res.body)).not.toContain("+50688889999");
  });
});
