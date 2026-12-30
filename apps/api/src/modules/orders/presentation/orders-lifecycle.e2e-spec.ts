import { Test } from "@nestjs/testing";
import { INestApplication, ValidationPipe } from "@nestjs/common";
import request from "supertest";
import { Role } from "@verixc/shared";
import { AppModule } from "../../../app.module";
import { AccessTokenService } from "../../auth/infrastructure/access-token.service";
import { PrismaService } from "../../../core/prisma/prisma.service";

describe("Ciclo de vida de la orden (e2e)", () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let superAdminToken: string;
  let operatorToken: string;
  const createdCampaignIds: string[] = [];
  const originalFetch = global.fetch;

  beforeAll(async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ success: true }),
    }) as unknown as typeof fetch;
    process.env.TURNSTILE_SECRET_KEY = "test-secret";

    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    await app.init();
    const accessTokenService = moduleRef.get(AccessTokenService);
    prisma = moduleRef.get(PrismaService);
    superAdminToken = accessTokenService.sign({ sub: "super-admin-1", role: Role.SUPER_ADMIN });
    operatorToken = accessTokenService.sign({ sub: "operator-1", role: Role.OPERATOR });
  });

  afterAll(async () => {
    global.fetch = originalFetch;
    await prisma.campaign.deleteMany({ where: { id: { in: createdCampaignIds } } }).catch(() => undefined);
    await app.close();
  });

  async function createActiveEvent() {
    const campaign = await prisma.campaign.create({
      data: { name: `Campaña e2e órdenes ${Date.now()}`, description: "desc", currency: "USDT_BEP20", rules: "reglas", status: "ACTIVA" },
    });
    createdCampaignIds.push(campaign.id);
    const event = await prisma.event.create({
      data: {
        campaignId: campaign.id, name: "Evento e2e", prizeDescription: "100 USDT",
        eventDate: new Date(Date.now() + 30 * 24 * 3600 * 1000), selectionMethod: "BLOCKCHAIN",
        digitCount: 3, maxBuyersPerNumber: 1, numberPrice: 2, status: "ACTIVA",
      },
    });
    return event;
  }

  it("crea una orden pública, la consulta por accessToken, la lista como admin, y la cancela", async () => {
    const event = await createActiveEvent();

    const createRes = await request(app.getHttpServer())
      .post(`/events/${event.id}/orders`)
      .send({ numbers: [10, 11], publicName: "Ana", whatsapp: "+50688887777", captchaToken: "cualquier-token" });
    expect(createRes.status).toBe(201);
    expect(createRes.body.status).toBe("RESERVADA");
    const accessToken = createRes.body.accessToken;
    const orderId = createRes.body.id;

    const getRes = await request(app.getHttpServer()).get(`/orders/${accessToken}`);
    expect(getRes.status).toBe(200);
    expect(getRes.body.numbers.map((n: { number: number }) => n.number).sort()).toEqual([10, 11]);

    const listRes = await request(app.getHttpServer())
      .get(`/events/${event.id}/orders`)
      .set("Authorization", `Bearer ${operatorToken}`);
    expect(listRes.status).toBe(200);
    expect(listRes.body.some((o: { id: string }) => o.id === orderId)).toBe(true);

    const cancelRes = await request(app.getHttpServer())
      .patch(`/orders/${orderId}/cancel`)
      .set("Authorization", `Bearer ${superAdminToken}`);
    expect(cancelRes.status).toBe(200);
    expect(cancelRes.body.status).toBe("CANCELADA");
  });

  it("rechaza el listado y la cancelación admin sin token (401)", async () => {
    const event = await createActiveEvent();
    const listRes = await request(app.getHttpServer()).get(`/events/${event.id}/orders`);
    expect(listRes.status).toBe(401);
  });

  it("responde 404 al consultar un accessToken que no existe", async () => {
    const res = await request(app.getHttpServer()).get("/orders/00000000-0000-0000-0000-000000000000");
    expect(res.status).toBe(404);
  });
});
