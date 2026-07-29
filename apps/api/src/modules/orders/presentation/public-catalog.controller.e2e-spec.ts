import { Test } from "@nestjs/testing";
import { INestApplication } from "@nestjs/common";
import request from "supertest";
import { AppModule } from "../../../app.module";
import { PrismaService } from "../../../core/prisma/prisma.service";

describe("PublicCatalogController (e2e)", () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const createdCampaignIds: string[] = [];

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
    prisma = moduleRef.get(PrismaService);
  });

  afterAll(async () => {
    await prisma.campaign.deleteMany({ where: { id: { in: createdCampaignIds } } }).catch(() => undefined);
    await app.close();
  });

  it("solo expone campañas y eventos ACTIVA, sin autenticación", async () => {
    const activeCampaign = await prisma.campaign.create({
      data: { name: `Campaña pública activa ${Date.now()}`, description: "desc", currency: "USDT_BEP20", rules: "reglas", status: "ACTIVA" },
    });
    const draftCampaign = await prisma.campaign.create({
      data: { name: `Campaña pública borrador ${Date.now()}`, description: "desc", currency: "USDT_BEP20", rules: "reglas" },
    });
    createdCampaignIds.push(activeCampaign.id, draftCampaign.id);

    const activeEvent = await prisma.event.create({
      data: {
        campaignId: activeCampaign.id, name: "Evento activo", prizeDescription: "100 USDT",
        eventDate: new Date("2026-12-01T20:00:00Z"), selectionMethod: "BLOCKCHAIN",
        digitCount: 2, maxBuyersPerNumber: 1, numberPrice: 2, status: "ACTIVA",
      },
    });

    const listCampaignsRes = await request(app.getHttpServer()).get("/public/campaigns");
    expect(listCampaignsRes.status).toBe(200);
    expect(listCampaignsRes.body.some((c: { id: string }) => c.id === activeCampaign.id)).toBe(true);
    expect(listCampaignsRes.body.some((c: { id: string }) => c.id === draftCampaign.id)).toBe(false);

    const getDraftRes = await request(app.getHttpServer()).get(`/public/campaigns/${draftCampaign.id}`);
    expect(getDraftRes.status).toBe(404);

    const listEventsRes = await request(app.getHttpServer()).get(`/public/campaigns/${activeCampaign.id}/events`);
    expect(listEventsRes.status).toBe(200);
    expect(listEventsRes.body.some((e: { id: string }) => e.id === activeEvent.id)).toBe(true);

    const getEventRes = await request(app.getHttpServer()).get(`/public/events/${activeEvent.id}`);
    expect(getEventRes.status).toBe(200);
    expect(getEventRes.body.numberPrice).toBeDefined();

    const numbersRes = await request(app.getHttpServer()).get(`/public/events/${activeEvent.id}/numbers`);
    expect(numbersRes.status).toBe(200);
    expect(numbersRes.body).toEqual([]);
  });
});
