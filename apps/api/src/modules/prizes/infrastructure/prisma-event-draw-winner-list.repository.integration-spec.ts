import { deleteCampaignCascade } from "../../../test-support/cleanup";
import { PrismaService } from "../../../core/prisma/prisma.service";
import { PrismaEventDrawWinnerListRepository } from "./prisma-event-draw-winner-list.repository";

describe("PrismaEventDrawWinnerListRepository (integración)", () => {
  let prisma: PrismaService;
  let repository: PrismaEventDrawWinnerListRepository;
  let campaignId: string;

  beforeAll(async () => {
    prisma = new PrismaService();
    await prisma.$connect();
    repository = new PrismaEventDrawWinnerListRepository(prisma);
    const campaign = await prisma.campaign.create({
      data: { name: "Campaña ganadores integración", description: "desc", currency: "USDT_BEP20", rules: "reglas" },
    });
    campaignId = campaign.id;
  });

  afterAll(async () => {
    await deleteCampaignCascade(prisma, campaignId);
    await prisma.$disconnect();
  });

  it("listByEvent devuelve vacío si el evento no tiene EventDraw todavía", async () => {
    const event = await prisma.event.create({
      data: {
        campaignId, name: "Evento sin sorteo", prizeDescription: "premio", eventDate: new Date(),
        selectionMethod: "BLOCKCHAIN", digitCount: 2, maxBuyersPerNumber: 1, numberPrice: 1, status: "ACTIVA",
      },
    });

    const result = await repository.listByEvent(event.id);

    expect(result).toEqual([]);
  });

  it("listByEvent devuelve el contacto completo del ganador, sus números, y delivery null si no hay entrega registrada", async () => {
    const event = await prisma.event.create({
      data: {
        campaignId, name: "Evento con ganador", prizeDescription: "premio", eventDate: new Date(),
        selectionMethod: "LOTTERY", digitCount: 2, maxBuyersPerNumber: 1, numberPrice: 1, status: "FINALIZADA",
      },
    });
    const order = await prisma.order.create({
      data: {
        eventId: event.id, publicName: "Ana Pérez", whatsapp: "+50688887777", telegram: "@ana", email: "ana@example.com",
        quantity: 1, unitPrice: 1, totalValue: 1, currency: "USDT_BEP20", status: "APROBADA", expiresAt: new Date(Date.now() + 15 * 60_000),
        numbers: { create: [{ eventId: event.id, number: 7 }] },
      },
    });
    const draw = await prisma.eventDraw.create({ data: { eventId: event.id, method: "LOTTERY", status: "COMPLETADO", winningNumber: "07" } });
    const winner = await prisma.eventDrawWinner.create({ data: { eventDrawId: draw.id, orderId: order.id } });

    const result = await repository.listByEvent(event.id);

    expect(result).toEqual([{
      eventDrawWinnerId: winner.id, orderId: order.id, publicName: "Ana Pérez", whatsapp: "+50688887777",
      telegram: "@ana", email: "ana@example.com", quantity: 1, numbers: [7], delivery: null,
    }]);
  });

  it("findById devuelve la referencia mínima (id, eventId, orderId) o null si no existe", async () => {
    const event = await prisma.event.create({
      data: {
        campaignId, name: "Evento findById", prizeDescription: "premio", eventDate: new Date(),
        selectionMethod: "LOTTERY", digitCount: 2, maxBuyersPerNumber: 1, numberPrice: 1, status: "FINALIZADA",
      },
    });
    const order = await prisma.order.create({
      data: {
        eventId: event.id, publicName: "Beto", whatsapp: "+50688887778", quantity: 1, unitPrice: 1, totalValue: 1,
        currency: "USDT_BEP20", status: "APROBADA", expiresAt: new Date(Date.now() + 15 * 60_000),
      },
    });
    const draw = await prisma.eventDraw.create({ data: { eventId: event.id, method: "LOTTERY", status: "COMPLETADO", winningNumber: "09" } });
    const winner = await prisma.eventDrawWinner.create({ data: { eventDrawId: draw.id, orderId: order.id } });

    const found = await repository.findById(winner.id);
    const notFound = await repository.findById("00000000-0000-0000-0000-000000000000");

    expect(found).toEqual({ id: winner.id, eventId: event.id, orderId: order.id });
    expect(notFound).toBeNull();
  });
});
