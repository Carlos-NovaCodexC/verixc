import { PrismaService } from "../../../core/prisma/prisma.service";
import { PrismaOrderRepository } from "./prisma-order.repository";

describe("PrismaOrderRepository (integración) — operaciones básicas", () => {
  let prisma: PrismaService;
  let repository: PrismaOrderRepository;
  let campaignId: string;
  let eventId: string;
  let orderId: string;

  beforeAll(async () => {
    prisma = new PrismaService();
    await prisma.$connect();
    repository = new PrismaOrderRepository(prisma);

    const campaign = await prisma.campaign.create({
      data: { name: "Campaña órdenes básicas", description: "desc", currency: "USDT_BEP20", rules: "reglas" },
    });
    campaignId = campaign.id;
    const event = await prisma.event.create({
      data: {
        campaignId,
        name: "Evento básico",
        prizeDescription: "100 USDT",
        eventDate: new Date("2026-12-01T20:00:00Z"),
        selectionMethod: "BLOCKCHAIN",
        digitCount: 3,
        maxBuyersPerNumber: 1,
        numberPrice: 2,
      },
    });
    eventId = event.id;
    const order = await prisma.order.create({
      data: {
        eventId,
        publicName: "Ana",
        whatsapp: "+50688887777",
        quantity: 1,
        unitPrice: 2,
        totalValue: 2,
        currency: "USDT_BEP20",
        expiresAt: new Date(Date.now() + 15 * 60_000),
        numbers: { create: [{ eventId, number: 42 }] },
      },
    });
    orderId = order.id;
  });

  afterAll(async () => {
    await prisma.campaign.delete({ where: { id: campaignId } }).catch(() => undefined);
    await prisma.$disconnect();
  });

  it("encuentra por id con sus números", async () => {
    const found = await repository.findById(orderId);
    expect(found?.publicName).toBe("Ana");
    expect(found?.numbers).toEqual([{ number: 42 }]);
  });

  it("encuentra por accessToken", async () => {
    const byId = await repository.findById(orderId);
    const found = await repository.findByAccessToken(byId!.accessToken);
    expect(found?.id).toBe(orderId);
  });

  it("devuelve null si el accessToken no existe", async () => {
    expect(await repository.findByAccessToken("00000000-0000-0000-0000-000000000000")).toBeNull();
  });

  it("lista órdenes por evento", async () => {
    const orders = await repository.listByEvent(eventId);
    expect(orders.some((o) => o.id === orderId)).toBe(true);
  });

  it("actualiza el estado", async () => {
    const updated = await repository.updateStatus(orderId, "CANCELADA");
    expect(updated.status).toBe("CANCELADA");
    await repository.updateStatus(orderId, "RESERVADA");
  });

  it("lista los números con el estado/expiración de su orden", async () => {
    const rows = await repository.listNumbersByEvent(eventId);
    const row = rows.find((r) => r.number === 42);
    expect(row?.orderStatus).toBe("RESERVADA");
  });

  it("encuentra órdenes RESERVADA vencidas", async () => {
    await prisma.order.update({ where: { id: orderId }, data: { expiresAt: new Date(Date.now() - 1000) } });
    const expired = await repository.findExpiredReserved(new Date());
    expect(expired.some((o) => o.id === orderId)).toBe(true);
    await prisma.order.update({ where: { id: orderId }, data: { expiresAt: new Date(Date.now() + 15 * 60_000) } });
  });
});
