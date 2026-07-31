import { PrismaClient } from "@prisma/client";
import { PrismaService } from "../../../core/prisma/prisma.service";
import { PrismaAnalyticsRepository } from "./prisma-analytics.repository";

const prisma = new PrismaClient();
const repository = new PrismaAnalyticsRepository(prisma as unknown as PrismaService);
const createdCampaignIds: string[] = [];

type SeedOrderStatus =
  | "RESERVADA" | "PAGO_EN_VERIFICACION" | "APROBADA" | "RECHAZADA" | "EXPIRADA" | "CANCELADA" | "REQUIERE_REVISION";

async function seedCampaignWithOrders(options: {
  currency: "USDT_BEP20" | "USDC_BEP20";
  orders: Array<{ status: SeedOrderStatus; totalValue: number }>;
  withCompletedDraw?: boolean;
  withDelivery?: boolean;
}): Promise<string> {
  const campaign = await prisma.campaign.create({
    data: { name: `Campaña analytics ${Date.now()}-${Math.random()}`, description: "desc", currency: options.currency, rules: "reglas" },
  });
  createdCampaignIds.push(campaign.id);
  const event = await prisma.event.create({
    data: {
      campaignId: campaign.id, name: "Evento analytics", prizeDescription: "premio",
      eventDate: new Date(Date.now() - 60_000), selectionMethod: "BLOCKCHAIN", digitCount: 2,
      maxBuyersPerNumber: 1, numberPrice: 1, status: "ACTIVA",
    },
  });

  let approvedOrderId: string | null = null;
  for (const [index, orderSpec] of options.orders.entries()) {
    const order = await prisma.order.create({
      data: {
        eventId: event.id, publicName: `Comprador ${index}`, whatsapp: `+5068888${index}000`,
        quantity: 1, unitPrice: orderSpec.totalValue, totalValue: orderSpec.totalValue,
        currency: options.currency, status: orderSpec.status, expiresAt: new Date(Date.now() + 60_000),
        numbers: { create: [{ eventId: event.id, number: index }] },
      },
    });
    if (orderSpec.status === "APROBADA") approvedOrderId = order.id;
  }

  if (options.withCompletedDraw && approvedOrderId) {
    const draw = await prisma.eventDraw.create({
      data: { eventId: event.id, method: "BLOCKCHAIN", status: "COMPLETADO", winningNumber: "00" },
    });
    const winner = await prisma.eventDrawWinner.create({ data: { eventDrawId: draw.id, orderId: approvedOrderId } });
    if (options.withDelivery) {
      await prisma.prizeDelivery.create({
        data: {
          eventDrawWinnerId: winner.id, destinationWallet: "0x1111111111111111111111111111111111111111",
          deliveryTxHash: `0xdelivery-${winner.id}`, deliveredAt: new Date(), registeredByUserId: "seed-user",
        },
      });
    }
  }

  return campaign.id;
}

afterAll(async () => {
  const events = await prisma.event.findMany({ where: { campaignId: { in: createdCampaignIds } }, select: { id: true } });
  const eventIds = events.map((e) => e.id);
  const draws = await prisma.eventDraw.findMany({ where: { eventId: { in: eventIds } }, select: { id: true } });
  const drawIds = draws.map((d) => d.id);
  const winners = await prisma.eventDrawWinner.findMany({ where: { eventDrawId: { in: drawIds } }, select: { id: true } });
  await prisma.prizeDelivery.deleteMany({ where: { eventDrawWinnerId: { in: winners.map((w) => w.id) } } });
  await prisma.eventDrawWinner.deleteMany({ where: { eventDrawId: { in: drawIds } } });
  await prisma.eventDraw.deleteMany({ where: { id: { in: drawIds } } });
  await prisma.order.deleteMany({ where: { eventId: { in: eventIds } } });
  await prisma.event.deleteMany({ where: { id: { in: eventIds } } });
  await prisma.campaign.deleteMany({ where: { id: { in: createdCampaignIds } } });
  await prisma.$disconnect();
});

describe("PrismaAnalyticsRepository", () => {
  describe("getOverviewData", () => {
    it("agrega conteos de órdenes por estado y suma de ingresos aprobados por moneda a través de campañas", async () => {
      await seedCampaignWithOrders({
        currency: "USDT_BEP20",
        orders: [{ status: "APROBADA", totalValue: 100 }, { status: "EXPIRADA", totalValue: 50 }],
        withCompletedDraw: true,
        withDelivery: true,
      });
      await seedCampaignWithOrders({
        currency: "USDC_BEP20",
        orders: [{ status: "APROBADA", totalValue: 40 }],
        withCompletedDraw: true,
        withDelivery: false,
      });

      const result = await repository.getOverviewData();

      expect(result.ordersByStatus.APROBADA).toBeGreaterThanOrEqual(2);
      expect(result.ordersByStatus.EXPIRADA).toBeGreaterThanOrEqual(1);
      expect(result.totalValueByStatusAndCurrency.APROBADA?.USDT_BEP20).toBeGreaterThanOrEqual(100);
      expect(result.totalValueByStatusAndCurrency.APROBADA?.USDC_BEP20).toBeGreaterThanOrEqual(40);
      expect(result.drawsCompletedCount).toBeGreaterThanOrEqual(2);
      expect(result.prizeDeliveredCount).toBeGreaterThanOrEqual(1);
      expect(result.prizePendingCount).toBeGreaterThanOrEqual(1);
    });
  });

  describe("listCampaignData", () => {
    it("devuelve una fila por campaña con sus propios datos aislados de otras campañas", async () => {
      const campaignAId = await seedCampaignWithOrders({
        currency: "USDT_BEP20",
        orders: [{ status: "APROBADA", totalValue: 75 }, { status: "RECHAZADA", totalValue: 20 }],
        withCompletedDraw: true,
        withDelivery: true,
      });
      const campaignBId = await seedCampaignWithOrders({
        currency: "USDT_BEP20",
        orders: [{ status: "RESERVADA", totalValue: 10 }],
      });

      const result = await repository.listCampaignData();

      const rowA = result.find((r) => r.campaignId === campaignAId);
      const rowB = result.find((r) => r.campaignId === campaignBId);
      expect(rowA).toBeDefined();
      expect(rowA?.ordersByStatus.APROBADA).toBe(1);
      expect(rowA?.ordersByStatus.RECHAZADA).toBe(1);
      expect(rowA?.totalValueByStatusAndCurrency.APROBADA?.USDT_BEP20).toBe(75);
      expect(rowA?.drawsCompletedCount).toBe(1);
      expect(rowA?.prizeDeliveredCount).toBe(1);

      expect(rowB).toBeDefined();
      expect(rowB?.ordersByStatus.RESERVADA).toBe(1);
      expect(rowB?.ordersByStatus.APROBADA ?? 0).toBe(0);
      expect(rowB?.drawsCompletedCount).toBe(0);
    });

    it("devuelve todo en cero para una campaña sin eventos", async () => {
      const campaign = await prisma.campaign.create({
        data: { name: `Campaña sin eventos ${Date.now()}`, description: "desc", currency: "USDT_BEP20", rules: "reglas" },
      });
      createdCampaignIds.push(campaign.id);

      const result = await repository.listCampaignData();

      const row = result.find((r) => r.campaignId === campaign.id);
      expect(row).toBeDefined();
      expect(row?.ordersByStatus).toEqual({});
      expect(row?.drawsCompletedCount).toBe(0);
      expect(row?.prizeDeliveredCount).toBe(0);
      expect(row?.prizePendingCount).toBe(0);
    });
  });
});
