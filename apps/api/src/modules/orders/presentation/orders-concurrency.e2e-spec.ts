import { Test } from "@nestjs/testing";
import { INestApplication, ValidationPipe } from "@nestjs/common";
import { ThrottlerGuard } from "@nestjs/throttler";
import request from "supertest";
import { AppModule } from "../../../app.module";
import { PrismaService } from "../../../core/prisma/prisma.service";

describe("Concurrencia real en la reserva de números (e2e)", () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const createdCampaignIds: string[] = [];
  const originalFetch = global.fetch;

  beforeAll(async () => {
    process.env.TURNSTILE_SECRET_KEY = "test-secret";
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ success: true }),
    }) as unknown as typeof fetch;

    // El rate limit anti-bot de POST /events/:eventId/orders (Tarea 16, limit:3
    // en 5 min) ya se verificó por separado y a fondo en la Tarea 18 — aquí se
    // desactiva para esta instancia de app porque esta prueba dispara 10
    // solicitudes reales desde el mismo IP en milisegundos, precisamente el
    // patrón que ese límite está diseñado para bloquear. Sin desactivarlo, 7 de
    // las 10 solicitudes nunca llegarían al caso de uso (429 en vez de 409), lo
    // cual no dice nada sobre el mecanismo de lock que esta prueba sí verifica.
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideGuard(ThrottlerGuard)
      .useValue({ canActivate: () => true })
      .compile();
    app = moduleRef.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    await app.init();
    prisma = moduleRef.get(PrismaService);
  });

  afterAll(async () => {
    global.fetch = originalFetch;
    await prisma.campaign.deleteMany({ where: { id: { in: createdCampaignIds } } }).catch(() => undefined);
    await app.close();
  });

  it("10 solicitudes HTTP simultáneas piden el mismo número con maxBuyersPerNumber=1 — exactamente 1 tiene éxito", async () => {
    const campaign = await prisma.campaign.create({
      data: { name: `Campaña concurrencia ${Date.now()}`, description: "desc", currency: "USDT_BEP20", rules: "reglas", status: "ACTIVA" },
    });
    createdCampaignIds.push(campaign.id);
    const event = await prisma.event.create({
      data: {
        campaignId: campaign.id, name: "Evento concurrencia", prizeDescription: "100 USDT",
        eventDate: new Date(Date.now() + 30 * 24 * 3600 * 1000), selectionMethod: "BLOCKCHAIN",
        digitCount: 3, maxBuyersPerNumber: 1, numberPrice: 2, status: "ACTIVA",
      },
    });

    const requests = Array.from({ length: 10 }, (_, i) =>
      request(app.getHttpServer())
        .post(`/events/${event.id}/orders`)
        .send({ numbers: [88], publicName: `Comprador ${i}`, whatsapp: `+5068888${String(i).padStart(4, "0")}`, captchaToken: "token-valido" }),
    );

    const responses = await Promise.all(requests);

    const created = responses.filter((r) => r.status === 201);
    const conflicted = responses.filter((r) => r.status === 409);
    expect(created).toHaveLength(1);
    expect(conflicted).toHaveLength(9);

    const numberRows = await prisma.orderNumber.findMany({ where: { eventId: event.id, number: 88 } });
    expect(numberRows).toHaveLength(1);
  }, 30_000);
});
