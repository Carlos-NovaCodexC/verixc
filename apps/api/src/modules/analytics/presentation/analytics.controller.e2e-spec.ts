import { Test } from "@nestjs/testing";
import { INestApplication, ValidationPipe } from "@nestjs/common";
import request from "supertest";
import { Role } from "@verixc/shared";
import { AppModule } from "../../../app.module";
import { PrismaService } from "../../../core/prisma/prisma.service";
import { AccessTokenService } from "../../auth/infrastructure/access-token.service";

describe("AnalyticsController (e2e)", () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let accessTokenService: AccessTokenService;
  const createdCampaignIds: string[] = [];

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    await app.init();
    prisma = moduleRef.get(PrismaService);
    accessTokenService = moduleRef.get(AccessTokenService);
  });

  afterAll(async () => {
    const events = await prisma.event.findMany({ where: { campaignId: { in: createdCampaignIds } }, select: { id: true } });
    const eventIds = events.map((e) => e.id);
    await prisma.order.deleteMany({ where: { eventId: { in: eventIds } } });
    await prisma.event.deleteMany({ where: { id: { in: eventIds } } });
    await prisma.campaign.deleteMany({ where: { id: { in: createdCampaignIds } } });
    await app.close();
  });

  it("GET /analytics/overview rechaza sin token (401)", async () => {
    const res = await request(app.getHttpServer()).get("/analytics/overview");
    expect(res.status).toBe(401);
  });

  it("GET /analytics/overview rechaza a un Operador (403)", async () => {
    const token = accessTokenService.sign({ sub: "operator-1", role: Role.OPERATOR });
    const res = await request(app.getHttpServer()).get("/analytics/overview").set("Authorization", `Bearer ${token}`);
    expect(res.status).toBe(403);
  });

  it("GET /analytics/campaigns rechaza a un Operador (403)", async () => {
    const token = accessTokenService.sign({ sub: "operator-1", role: Role.OPERATOR });
    const res = await request(app.getHttpServer()).get("/analytics/campaigns").set("Authorization", `Bearer ${token}`);
    expect(res.status).toBe(403);
  });

  it("flujo real: un Super Admin ve una campaña recién sembrada con sus métricas correctas", async () => {
    const superAdminToken = accessTokenService.sign({ sub: "super-admin-1", role: Role.SUPER_ADMIN });
    const campaign = await prisma.campaign.create({
      data: { name: `Campaña analytics e2e ${Date.now()}`, description: "desc", currency: "USDT_BEP20", rules: "reglas" },
    });
    createdCampaignIds.push(campaign.id);
    const event = await prisma.event.create({
      data: {
        campaignId: campaign.id, name: "Evento analytics e2e", prizeDescription: "premio",
        eventDate: new Date(Date.now() - 60_000), selectionMethod: "BLOCKCHAIN", digitCount: 2,
        maxBuyersPerNumber: 1, numberPrice: 1, status: "ACTIVA",
      },
    });
    await prisma.order.create({
      data: {
        eventId: event.id, publicName: "Comprador E2E", whatsapp: "+50688880000", quantity: 1, unitPrice: 60, totalValue: 60,
        currency: "USDT_BEP20", status: "APROBADA", expiresAt: new Date(Date.now() + 60_000),
        numbers: { create: [{ eventId: event.id, number: 1 }] },
      },
    });

    const overviewRes = await request(app.getHttpServer()).get("/analytics/overview").set("Authorization", `Bearer ${superAdminToken}`);
    expect(overviewRes.status).toBe(200);
    expect(overviewRes.body.ordersByStatus.APROBADA).toBeGreaterThanOrEqual(1);

    const campaignsRes = await request(app.getHttpServer()).get("/analytics/campaigns").set("Authorization", `Bearer ${superAdminToken}`);
    expect(campaignsRes.status).toBe(200);
    const found = campaignsRes.body.find((c: { campaignId: string }) => c.campaignId === campaign.id);
    expect(found).toBeDefined();
    expect(found.totalOrders).toBe(1);
    expect(found.conversionRate).toBe(1);
    expect(found.revenue).toBe(60);
  });
});
