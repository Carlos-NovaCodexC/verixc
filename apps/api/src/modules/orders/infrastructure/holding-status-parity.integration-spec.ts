import { deleteCampaignCascade } from "../../../test-support/cleanup";
import { PrismaService } from "../../../core/prisma/prisma.service";
import { isHoldingNumber, OrderStatus } from "../domain/order";
import { PrismaOrderRepository } from "./prisma-order.repository";

const ALL_STATUSES: OrderStatus[] = [
  "RESERVADA", "PAGO_EN_VERIFICACION", "APROBADA", "RECHAZADA", "EXPIRADA", "CANCELADA", "REQUIERE_REVISION",
];

describe("Paridad isHoldingNumber vs. filtro Prisma de reserveOrder", () => {
  let prisma: PrismaService;
  let repository: PrismaOrderRepository;
  let campaignId: string;
  let eventId: string;
  let nextNumber = 0;

  beforeAll(async () => {
    prisma = new PrismaService();
    await prisma.$connect();
    repository = new PrismaOrderRepository(prisma);

    const campaign = await prisma.campaign.create({
      data: { name: "Campaña paridad", description: "desc", currency: "USDT_BEP20", rules: "reglas" },
    });
    campaignId = campaign.id;
    const event = await prisma.event.create({
      data: {
        campaignId, name: "Evento paridad", prizeDescription: "100 USDT",
        eventDate: new Date("2026-12-01T20:00:00Z"), selectionMethod: "BLOCKCHAIN",
        digitCount: 3, maxBuyersPerNumber: 999, numberPrice: 2,
      },
    });
    eventId = event.id;
  });

  afterAll(async () => {
    await deleteCampaignCascade(prisma, campaignId);
    await prisma.$disconnect();
  });

  it.each(ALL_STATUSES.flatMap((status) => [
    { status, expired: false },
    { status, expired: true },
  ]))("status=$status expired=$expired: isHoldingNumber coincide con el filtro Prisma", async ({ status, expired }) => {
    // Número único por caso (determinista): con aleatorios, dos casos podían chocar en el mismo número del mismo evento.
    const number = nextNumber++;
    const expiresAt = expired ? new Date(Date.now() - 60_000) : new Date(Date.now() + 60_000);

    await prisma.order.create({
      data: {
        eventId, publicName: "Ana", whatsapp: "+1", quantity: 1, unitPrice: 2, totalValue: 2,
        currency: "USDT_BEP20", status, expiresAt,
        numbers: { create: [{ eventId, number }] },
      },
    });

    const expectedByDomainFn = isHoldingNumber({ status, expiresAt }, new Date());

    const rows = await repository.listNumbersByEvent(eventId);
    const matchingRow = rows.find((r) => r.number === number);
    const actualByDomainFn = matchingRow
      ? isHoldingNumber({ status: matchingRow.orderStatus, expiresAt: matchingRow.orderExpiresAt }, new Date())
      : false;

    // El filtro Prisma real de reserveOrder: si esta fila cuenta contra el cupo,
    // reservar TODOS los cupos restantes menos uno debe dejar el número exactamente
    // en el límite (maxBuyersPerNumber=1 con esta fila ya existente lo agota).
    const reserveResult = await repository.reserveOrder({
      eventId, numbers: [number], maxBuyersPerNumber: 1,
      publicName: "Beto", whatsapp: "+2", telegram: null,
      unitPrice: 2, currency: "USDT_BEP20", expiresAt: new Date(Date.now() + 60_000),
      ip: null, userAgent: null,
    });
    const expectedByPrismaFilter = reserveResult.status === "unavailable";

    expect(actualByDomainFn).toBe(expectedByDomainFn);
    expect(expectedByPrismaFilter).toBe(expectedByDomainFn);

    if (reserveResult.status === "created") {
      await prisma.order.delete({ where: { id: reserveResult.order.id } }).catch(() => undefined);
    }
  });
});
