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

  it("solo expone campañas ACTIVA, sin autenticación", async () => {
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
        eventDate: new Date(Date.now() + 30 * 24 * 3600 * 1000), selectionMethod: "BLOCKCHAIN",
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

  it("expone eventos ACTIVA y FINALIZADA (auditoría pública permanente), oculta BORRADOR y CANCELADA", async () => {
    const campaign = await prisma.campaign.create({
      data: { name: `Campaña pública mixta ${Date.now()}`, description: "desc", currency: "USDT_BEP20", rules: "reglas", status: "ACTIVA" },
    });
    createdCampaignIds.push(campaign.id);

    const baseEventData = {
      campaignId: campaign.id, prizeDescription: "100 USDT", eventDate: new Date(Date.now() + 30 * 24 * 3600 * 1000),
      selectionMethod: "BLOCKCHAIN" as const, digitCount: 2, maxBuyersPerNumber: 1, numberPrice: 2,
    };
    const finalizedEvent = await prisma.event.create({ data: { ...baseEventData, name: "Evento finalizado", status: "FINALIZADA" } });
    const draftEvent = await prisma.event.create({ data: { ...baseEventData, name: "Evento borrador", status: "BORRADOR" } });
    const cancelledEvent = await prisma.event.create({ data: { ...baseEventData, name: "Evento cancelado", status: "CANCELADA" } });

    const listEventsRes = await request(app.getHttpServer()).get(`/public/campaigns/${campaign.id}/events`);
    expect(listEventsRes.status).toBe(200);
    const listedIds = listEventsRes.body.map((e: { id: string }) => e.id);
    expect(listedIds).toContain(finalizedEvent.id);
    expect(listedIds).not.toContain(draftEvent.id);
    expect(listedIds).not.toContain(cancelledEvent.id);

    const getFinalizedRes = await request(app.getHttpServer()).get(`/public/events/${finalizedEvent.id}`);
    expect(getFinalizedRes.status).toBe(200);
    expect(getFinalizedRes.body.status).toBe("FINALIZADA");

    const getDraftRes = await request(app.getHttpServer()).get(`/public/events/${draftEvent.id}`);
    expect(getDraftRes.status).toBe(404);

    const getCancelledRes = await request(app.getHttpServer()).get(`/public/events/${cancelledEvent.id}`);
    expect(getCancelledRes.status).toBe(404);
  });
});
