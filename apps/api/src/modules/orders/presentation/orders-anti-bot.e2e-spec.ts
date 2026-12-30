import { Test } from "@nestjs/testing";
import { INestApplication, ValidationPipe } from "@nestjs/common";
import request from "supertest";
import { AppModule } from "../../../app.module";
import { PrismaService } from "../../../core/prisma/prisma.service";

describe("Protección anti-bot en creación de órdenes (e2e)", () => {
  const createdCampaignIds: string[] = [];
  const originalFetch = global.fetch;
  let lastPrisma: PrismaService | undefined;

  afterAll(async () => {
    global.fetch = originalFetch;
    await lastPrisma?.campaign.deleteMany({ where: { id: { in: createdCampaignIds } } }).catch(() => undefined);
  });

  // Cada test arranca su propia instancia de la app (y por lo tanto su propio
  // almacenamiento en memoria del ThrottlerGuard) — comparten instancia haría
  // que la solicitud con CAPTCHA inválido del primer test consumiera una de
  // las 3 solicitudes permitidas en la ventana de 5 minutos del segundo test.
  async function createApp(): Promise<{ app: INestApplication; prisma: PrismaService }> {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    const app = moduleRef.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    await app.init();
    const prisma = moduleRef.get(PrismaService);
    lastPrisma = prisma;
    return { app, prisma };
  }

  async function createActiveEvent(prisma: PrismaService) {
    const campaign = await prisma.campaign.create({
      data: { name: `Campaña anti-bot ${Date.now()}`, description: "desc", currency: "USDT_BEP20", rules: "reglas", status: "ACTIVA" },
    });
    createdCampaignIds.push(campaign.id);
    return prisma.event.create({
      data: {
        campaignId: campaign.id, name: "Evento anti-bot", prizeDescription: "100 USDT",
        eventDate: new Date(Date.now() + 30 * 24 * 3600 * 1000), selectionMethod: "BLOCKCHAIN",
        digitCount: 3, maxBuyersPerNumber: 10, numberPrice: 2, status: "ACTIVA",
      },
    });
  }

  it("rechaza la creación de orden con CAPTCHA inválido, sin reservar nada", async () => {
    process.env.TURNSTILE_SECRET_KEY = "test-secret";
    global.fetch = jest.fn().mockResolvedValue({ ok: true, json: async () => ({ success: false }) }) as unknown as typeof fetch;

    const { app, prisma } = await createApp();
    const event = await createActiveEvent(prisma);
    const res = await request(app.getHttpServer())
      .post(`/events/${event.id}/orders`)
      .send({ numbers: [50], publicName: "Ana", whatsapp: "+50688887777", captchaToken: "token-invalido" });

    expect(res.status).toBe(400);

    const orders = await prisma.order.findMany({ where: { eventId: event.id } });
    expect(orders).toHaveLength(0);

    await app.close();
  });

  it("rechaza la 4ª solicitud en la ventana de 5 minutos (429)", async () => {
    global.fetch = jest.fn().mockResolvedValue({ ok: true, json: async () => ({ success: true }) }) as unknown as typeof fetch;

    const { app, prisma } = await createApp();
    const event = await createActiveEvent(prisma);
    const attempt = (number: number) =>
      request(app.getHttpServer())
        .post(`/events/${event.id}/orders`)
        .send({ numbers: [number], publicName: "Ana", whatsapp: "+50688887777", captchaToken: "token-valido" });

    const first = await attempt(1);
    const second = await attempt(2);
    const third = await attempt(3);
    const fourth = await attempt(4);

    expect([first.status, second.status, third.status]).toEqual([201, 201, 201]);
    expect(fourth.status).toBe(429);

    await app.close();
  });
});
