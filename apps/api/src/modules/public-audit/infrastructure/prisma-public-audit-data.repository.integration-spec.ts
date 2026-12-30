import { PrismaService } from "../../../core/prisma/prisma.service";
import { PrismaPublicAuditDataRepository } from "./prisma-public-audit-data.repository";

describe("PrismaPublicAuditDataRepository (integración)", () => {
  let prisma: PrismaService;
  let repository: PrismaPublicAuditDataRepository;
  let campaignId: string;
  const createdEventIds: string[] = [];

  beforeAll(async () => {
    prisma = new PrismaService();
    await prisma.$connect();
    repository = new PrismaPublicAuditDataRepository(prisma);
    const campaign = await prisma.campaign.create({
      data: { name: "Campaña public-audit-data integración", description: "desc", currency: "USDT_BEP20", rules: "reglas" },
    });
    campaignId = campaign.id;
  });

  afterAll(async () => {
    // Orden de borrado obligatorio por las FK RESTRICT ya documentadas en este
    // proyecto (Módulo 6, Tarea 7): EventDrawWinner.orderId -> Order.id y
    // Order.eventId -> Event.id son RESTRICT, no CASCADE. Hay que borrar
    // EventDrawWinner (que cascadea PrizeDelivery) antes que Order, y Order
    // antes que Event/Campaign — el orden inverso deja huérfano el árbol
    // completo silenciosamente en la base de dev.
    const draws = await prisma.eventDraw.findMany({ where: { eventId: { in: createdEventIds } }, select: { id: true } });
    await prisma.eventDrawWinner.deleteMany({ where: { eventDrawId: { in: draws.map((d) => d.id) } } }).catch(() => undefined);
    await prisma.order.deleteMany({ where: { eventId: { in: createdEventIds } } }).catch(() => undefined);
    await prisma.event.deleteMany({ where: { id: { in: createdEventIds } } }).catch(() => undefined);
    await prisma.campaign.delete({ where: { id: campaignId } }).catch(() => undefined);
    await prisma.$disconnect();
  });

  it("findEventForAudit devuelve campaña + evento agregados, con numberPrice como number", async () => {
    const event = await prisma.event.create({
      data: {
        campaignId, name: "Evento agregado", prizeDescription: "premio", eventDate: new Date("2026-12-01T20:00:00.000Z"),
        selectionMethod: "BLOCKCHAIN", digitCount: 3, maxBuyersPerNumber: 1, numberPrice: 2.5, salesCutoffMinutes: 90, status: "ACTIVA",
      },
    });
    createdEventIds.push(event.id);

    const result = await repository.findEventForAudit(event.id);

    expect(result).toEqual({
      id: event.id, campaignId, campaignName: "Campaña public-audit-data integración", eventName: "Evento agregado",
      eventDate: new Date("2026-12-01T20:00:00.000Z"), salesCutoffMinutes: 90, selectionMethod: "BLOCKCHAIN",
      currency: "USDT_BEP20", numberPrice: 2.5, digitCount: 3, drawRuleVersion: 1,
    });
  });

  it("findEventForAudit devuelve null si el evento no existe", async () => {
    const result = await repository.findEventForAudit("00000000-0000-0000-0000-000000000000");
    expect(result).toBeNull();
  });

  it("listApprovedParticipantsBeforeCutoff incluye solo APROBADA creadas antes del corte, con publicName + números, sin datos de contacto", async () => {
    const event = await prisma.event.create({
      data: {
        campaignId, name: "Evento participantes", prizeDescription: "premio", eventDate: new Date(),
        selectionMethod: "BLOCKCHAIN", digitCount: 2, maxBuyersPerNumber: 1, numberPrice: 1, status: "ACTIVA",
      },
    });
    createdEventIds.push(event.id);
    const cutoffAt = new Date("2026-01-15T00:00:00.000Z");

    const beforeCutoffApproved = await prisma.order.create({
      data: {
        eventId: event.id, publicName: "Ana Pérez", whatsapp: "+50688887777",
        quantity: 1, unitPrice: 1, totalValue: 1, currency: "USDT_BEP20", status: "APROBADA",
        expiresAt: new Date(Date.now() + 15 * 60_000), createdAt: new Date("2026-01-10T00:00:00.000Z"),
        numbers: { create: [{ eventId: event.id, number: 7 }] },
      },
    });
    await prisma.order.create({
      data: {
        eventId: event.id, publicName: "Beto tarde", whatsapp: "+50688887778",
        quantity: 1, unitPrice: 1, totalValue: 1, currency: "USDT_BEP20", status: "APROBADA",
        expiresAt: new Date(Date.now() + 15 * 60_000), createdAt: new Date("2026-01-20T00:00:00.000Z"),
        numbers: { create: [{ eventId: event.id, number: 8 }] },
      },
    });
    await prisma.order.create({
      data: {
        eventId: event.id, publicName: "Carla rechazada", whatsapp: "+50688887779",
        quantity: 1, unitPrice: 1, totalValue: 1, currency: "USDT_BEP20", status: "RECHAZADA",
        expiresAt: new Date(Date.now() + 15 * 60_000), createdAt: new Date("2026-01-10T00:00:00.000Z"),
        numbers: { create: [{ eventId: event.id, number: 9 }] },
      },
    });

    const result = await repository.listApprovedParticipantsBeforeCutoff(event.id, cutoffAt);

    expect(result).toEqual([{ publicName: "Ana Pérez", numbers: [7] }]);
    // Confirmación positiva de privacidad: ningún campo de contacto en la salida.
    expect(JSON.stringify(result)).not.toContain("whatsapp");
    expect(JSON.stringify(result)).not.toContain("+50688887777");
    expect(JSON.stringify(result)).not.toContain("ana@example.com");
    void beforeCutoffApproved;
  });

  it("countApprovedParticipantsLive cuenta todas las APROBADA sin filtro de fecha", async () => {
    const event = await prisma.event.create({
      data: {
        campaignId, name: "Evento conteo vivo", prizeDescription: "premio", eventDate: new Date(),
        selectionMethod: "BLOCKCHAIN", digitCount: 2, maxBuyersPerNumber: 1, numberPrice: 1, status: "ACTIVA",
      },
    });
    createdEventIds.push(event.id);
    await prisma.order.create({
      data: {
        eventId: event.id, publicName: "X", whatsapp: "+1", quantity: 1, unitPrice: 1, totalValue: 1,
        currency: "USDT_BEP20", status: "APROBADA", expiresAt: new Date(Date.now() + 15 * 60_000),
      },
    });
    await prisma.order.create({
      data: {
        eventId: event.id, publicName: "Y", whatsapp: "+2", quantity: 1, unitPrice: 1, totalValue: 1,
        currency: "USDT_BEP20", status: "RESERVADA", expiresAt: new Date(Date.now() + 15 * 60_000),
      },
    });

    const count = await repository.countApprovedParticipantsLive(event.id);

    expect(count).toBe(1);
  });

  it("findDrawResult, findWinner, findPrizeDelivery y listReceivingWallets devuelven null/[] cuando no hay datos", async () => {
    const event = await prisma.event.create({
      data: {
        campaignId, name: "Evento sin sorteo", prizeDescription: "premio", eventDate: new Date(),
        selectionMethod: "BLOCKCHAIN", digitCount: 2, maxBuyersPerNumber: 1, numberPrice: 1, status: "ACTIVA",
      },
    });
    createdEventIds.push(event.id);

    expect(await repository.findDrawResult(event.id)).toBeNull();
    expect(await repository.findWinner(event.id)).toBeNull();
    expect(await repository.listReceivingWallets(event.id)).toEqual([]);
  });

  it("findDrawResult, findWinner y findPrizeDelivery devuelven los datos reales de un sorteo completado", async () => {
    const event = await prisma.event.create({
      data: {
        campaignId, name: "Evento completo", prizeDescription: "premio", eventDate: new Date(),
        selectionMethod: "BLOCKCHAIN", digitCount: 2, maxBuyersPerNumber: 1, numberPrice: 1, status: "FINALIZADA",
      },
    });
    createdEventIds.push(event.id);
    const order = await prisma.order.create({
      data: {
        eventId: event.id, publicName: "Ganador Real", whatsapp: "+50688880000", quantity: 1, unitPrice: 1, totalValue: 1,
        currency: "USDT_BEP20", status: "APROBADA", expiresAt: new Date(Date.now() + 15 * 60_000),
        numbers: { create: [{ eventId: event.id, number: 7 }] },
      },
    });
    const draw = await prisma.eventDraw.create({
      data: {
        eventId: event.id, method: "BLOCKCHAIN", status: "COMPLETADO", winningNumber: "07",
        blockNumber: 123456n, blockHash: "0xabc", sha256Hash: "deadbeef",
      },
    });
    const winner = await prisma.eventDrawWinner.create({ data: { eventDrawId: draw.id, orderId: order.id } });
    await prisma.prizeDelivery.create({
      data: {
        eventDrawWinnerId: winner.id, destinationWallet: "0x1111111111111111111111111111111111111111",
        deliveryTxHash: "0xdeliveryhash", deliveredAt: new Date("2026-08-01T12:00:00.000Z"), registeredByUserId: "admin-1",
      },
    });

    const drawResult = await repository.findDrawResult(event.id);
    const winnerResult = await repository.findWinner(event.id);
    const deliveryResult = await repository.findPrizeDelivery(winner.id);

    expect(drawResult).toEqual({
      method: "BLOCKCHAIN", status: "COMPLETADO", winningNumber: "07", blockNumber: "123456", blockHash: "0xabc",
      sha256Hash: "deadbeef", lotteryName: null, officialUrl: null, screenshotUrl: null,
      winnerIndex: null, soldNumbersCount: null, blockTimestamp: null, blockFinalized: null, crossChecked: null,
    });
    expect(winnerResult).toEqual({ eventDrawWinnerId: winner.id, publicName: "Ganador Real", numbers: [7], quantity: 1 });
    expect(deliveryResult).toEqual({
      destinationWallet: "0x1111111111111111111111111111111111111111", deliveryTxHash: "0xdeliveryhash",
      deliveredAt: new Date("2026-08-01T12:00:00.000Z"),
      verifiedOnChain: false, verifiedBlockNumber: null, verifiedAmount: null,
    });
    expect(JSON.stringify(winnerResult)).not.toContain("+50688880000");
  });

  it("listReceivingWallets devuelve el historial completo", async () => {
    const event = await prisma.event.create({
      data: {
        campaignId, name: "Evento wallets", prizeDescription: "premio", eventDate: new Date(),
        selectionMethod: "BLOCKCHAIN", digitCount: 2, maxBuyersPerNumber: 1, numberPrice: 1, status: "ACTIVA",
      },
    });
    createdEventIds.push(event.id);
    await prisma.eventReceivingWallet.create({
      data: { eventId: event.id, address: "0xAAA", label: "Principal", isActive: true },
    });

    const wallets = await repository.listReceivingWallets(event.id);

    expect(wallets).toEqual([
      expect.objectContaining({ address: "0xAAA", label: "Principal", isActive: true, deactivatedAt: null }),
    ]);
  });
});
