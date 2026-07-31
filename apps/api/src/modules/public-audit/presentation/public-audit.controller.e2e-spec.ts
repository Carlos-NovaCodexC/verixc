import { Test } from "@nestjs/testing";
import { INestApplication, ValidationPipe } from "@nestjs/common";
import request from "supertest";
import { AppModule } from "../../../app.module";
import { PrismaService } from "../../../core/prisma/prisma.service";

describe("PublicAuditController — GET /public/audit/events/:eventId (e2e)", () => {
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
    // Orden de borrado por las FK RESTRICT ya documentadas (Módulo 6 Tarea 7,
    // Módulo 7 Tarea 5): EventDrawWinner antes que Order, Order antes que Event.
    const draws = await prisma.eventDraw.findMany({ where: { eventId: { in: eventIds } }, select: { id: true } });
    await prisma.eventDrawWinner.deleteMany({ where: { eventDrawId: { in: draws.map((d) => d.id) } } }).catch(() => undefined);
    await prisma.eventAuditReport.deleteMany({ where: { eventId: { in: eventIds } } }).catch(() => undefined);
    await prisma.order.deleteMany({ where: { eventId: { in: eventIds } } }).catch(() => undefined);
    await prisma.campaign.deleteMany({ where: { id: { in: createdCampaignIds } } }).catch(() => undefined);
    await app.close();
  });

  it("404 si el evento no existe", async () => {
    const res = await request(app.getHttpServer()).get("/public/audit/events/00000000-0000-0000-0000-000000000000");
    expect(res.status).toBe(404);
  });

  it("flujo real: antes del cierre de ventas devuelve pendiente_cierre_ventas y conteo en vivo, sin generar PDF", async () => {
    const campaign = await prisma.campaign.create({
      data: { name: `Campaña audit e2e ${Date.now()}`, description: "desc", currency: "USDT_BEP20", rules: "reglas" },
    });
    createdCampaignIds.push(campaign.id);
    const event = await prisma.event.create({
      data: {
        campaignId: campaign.id, name: "Evento audit e2e", prizeDescription: "100 USDT",
        eventDate: new Date(Date.now() + 3 * 60 * 60_000), selectionMethod: "BLOCKCHAIN", digitCount: 2,
        maxBuyersPerNumber: 1, numberPrice: 1, salesCutoffMinutes: 120, status: "ACTIVA",
      },
    });
    await prisma.order.create({
      data: {
        eventId: event.id, publicName: "Ana Pérez", whatsapp: "+50688887777", quantity: 1, unitPrice: 1, totalValue: 1,
        currency: "USDT_BEP20", status: "APROBADA", expiresAt: new Date(Date.now() + 15 * 60_000),
        numbers: { create: [{ eventId: event.id, number: 7 }] },
      },
    });

    const res = await request(app.getHttpServer()).get(`/public/audit/events/${event.id}`);

    expect(res.status).toBe(200);
    expect(res.body.pdfReportStatus).toBe("pendiente_cierre_ventas");
    expect(res.body.pdfReport).toBeNull();
    expect(res.body.liveApprovedParticipantCount).toBe(1);
    expect(JSON.stringify(res.body)).not.toContain("+50688887777");
    const reportInDb = await prisma.eventAuditReport.findUnique({ where: { eventId: event.id } });
    expect(reportInDb).toBeNull();
  });

  it("flujo real: tras el cierre de ventas genera el PDF una sola vez y lo reutiliza en la segunda llamada", async () => {
    const campaign = await prisma.campaign.create({
      data: { name: `Campaña audit e2e cierre ${Date.now()}`, description: "desc", currency: "USDT_BEP20", rules: "reglas" },
    });
    createdCampaignIds.push(campaign.id);
    const event = await prisma.event.create({
      data: {
        campaignId: campaign.id, name: "Evento cierre pasado", prizeDescription: "100 USDT",
        eventDate: new Date(Date.now() - 60_000), selectionMethod: "BLOCKCHAIN", digitCount: 2,
        maxBuyersPerNumber: 1, numberPrice: 1, salesCutoffMinutes: 0, status: "ACTIVA",
      },
    });
    await prisma.order.create({
      data: {
        eventId: event.id, publicName: "Beto Gómez", whatsapp: "+50688887778", quantity: 1, unitPrice: 1, totalValue: 1,
        currency: "USDT_BEP20", status: "APROBADA", expiresAt: new Date(Date.now() + 15 * 60_000),
        createdAt: new Date(Date.now() - 2 * 60_000),
        numbers: { create: [{ eventId: event.id, number: 3 }] },
      },
    });

    const first = await request(app.getHttpServer()).get(`/public/audit/events/${event.id}`);
    const second = await request(app.getHttpServer()).get(`/public/audit/events/${event.id}`);

    expect(first.status).toBe(200);
    expect(first.body.pdfReportStatus).toBe("disponible");
    expect(first.body.pdfReport.pdfSha256).toMatch(/^[0-9a-f]{64}$/);
    expect(second.body.pdfReport.pdfSha256).toBe(first.body.pdfReport.pdfSha256);
    const reportsInDb = await prisma.eventAuditReport.count({ where: { eventId: event.id } });
    expect(reportsInDb).toBe(1);
  });

  it("concurrencia real: dos requests casi simultáneas tras el cierre de ventas generan una sola fila EventAuditReport", async () => {
    const campaign = await prisma.campaign.create({
      data: { name: `Campaña audit e2e concurrencia ${Date.now()}`, description: "desc", currency: "USDT_BEP20", rules: "reglas" },
    });
    createdCampaignIds.push(campaign.id);
    const event = await prisma.event.create({
      data: {
        campaignId: campaign.id, name: "Evento concurrencia", prizeDescription: "100 USDT",
        eventDate: new Date(Date.now() - 60_000), selectionMethod: "BLOCKCHAIN", digitCount: 2,
        maxBuyersPerNumber: 1, numberPrice: 1, salesCutoffMinutes: 0, status: "ACTIVA",
      },
    });
    await prisma.order.create({
      data: {
        eventId: event.id, publicName: "Concurrente", whatsapp: "+50688889999", quantity: 1, unitPrice: 1, totalValue: 1,
        currency: "USDT_BEP20", status: "APROBADA", expiresAt: new Date(Date.now() + 15 * 60_000),
        createdAt: new Date(Date.now() - 2 * 60_000),
        numbers: { create: [{ eventId: event.id, number: 1 }] },
      },
    });

    const results = await Promise.all(
      Array.from({ length: 10 }, () => request(app.getHttpServer()).get(`/public/audit/events/${event.id}`)),
    );

    results.forEach((res) => expect(res.status).toBe(200));
    const hashes = new Set(results.map((res) => res.body.pdfReport.pdfSha256));
    expect(hashes.size).toBe(1); // las 10 respuestas apuntan al mismo PDF/hash único.

    const reportsInDb = await prisma.eventAuditReport.count({ where: { eventId: event.id } });
    expect(reportsInDb).toBe(1); // exactamente una fila, sin importar cuántas requests dispararon la generación.
  });
});
