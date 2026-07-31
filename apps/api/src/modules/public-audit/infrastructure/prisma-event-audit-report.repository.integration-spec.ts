import { PrismaService } from "../../../core/prisma/prisma.service";
import { PrismaEventAuditReportRepository } from "./prisma-event-audit-report.repository";

describe("PrismaEventAuditReportRepository (integración)", () => {
  let prisma: PrismaService;
  let repository: PrismaEventAuditReportRepository;
  let campaignId: string;
  const createdEventIds: string[] = [];

  beforeAll(async () => {
    prisma = new PrismaService();
    await prisma.$connect();
    repository = new PrismaEventAuditReportRepository(prisma);
    const campaign = await prisma.campaign.create({
      data: { name: "Campaña audit report integración", description: "desc", currency: "USDT_BEP20", rules: "reglas" },
    });
    campaignId = campaign.id;
  });

  afterAll(async () => {
    await prisma.eventAuditReport.deleteMany({ where: { eventId: { in: createdEventIds } } }).catch(() => undefined);
    await prisma.event.deleteMany({ where: { id: { in: createdEventIds } } }).catch(() => undefined);
    await prisma.campaign.delete({ where: { id: campaignId } }).catch(() => undefined);
    await prisma.$disconnect();
  });

  async function createEvent() {
    const event = await prisma.event.create({
      data: {
        campaignId, name: "Evento audit report", prizeDescription: "premio", eventDate: new Date(),
        selectionMethod: "BLOCKCHAIN", digitCount: 2, maxBuyersPerNumber: 1, numberPrice: 1, status: "ACTIVA",
      },
    });
    createdEventIds.push(event.id);
    return event;
  }

  it("create/findByEventId/findByPdfSha256 funcionan sobre Postgres real", async () => {
    const event = await createEvent();

    const created = await repository.create({
      eventId: event.id, pdfPath: `/uploads/events/${event.id}/audit-reports/x.pdf`,
      pdfSha256: "a".repeat(64), participantCount: 3,
    });

    const byEventId = await repository.findByEventId(event.id);
    const byHash = await repository.findByPdfSha256("a".repeat(64));

    expect(byEventId).toEqual(created);
    expect(byHash).toEqual(created);
  });

  it("findByEventId y findByPdfSha256 devuelven null si no existen", async () => {
    const notFoundById = await repository.findByEventId("00000000-0000-0000-0000-000000000000");
    const notFoundByHash = await repository.findByPdfSha256("f".repeat(64));

    expect(notFoundById).toBeNull();
    expect(notFoundByHash).toBeNull();
  });

  it("rechaza un segundo reporte para el mismo evento (unicidad real de eventId)", async () => {
    const event = await createEvent();
    await repository.create({
      eventId: event.id, pdfPath: `/uploads/events/${event.id}/audit-reports/x.pdf`,
      pdfSha256: "b".repeat(64), participantCount: 1,
    });

    await expect(
      repository.create({
        eventId: event.id, pdfPath: `/uploads/events/${event.id}/audit-reports/y.pdf`,
        pdfSha256: "c".repeat(64), participantCount: 2,
      }),
    ).rejects.toThrow();
  });
});
