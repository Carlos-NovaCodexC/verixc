import { PrismaService } from "../../../core/prisma/prisma.service";
import { deleteCampaignCascade } from "../../../test-support/cleanup";
import { PrismaOrderRepository } from "./prisma-order.repository";

const newWallet = () => "0x" + Math.floor(Math.random() * 1e15).toString(16).padStart(40, "0");

describe("PrismaOrderRepository — monto único a pagar (E5)", () => {
  let prisma: PrismaService;
  let repository: PrismaOrderRepository;
  const campaignIds: string[] = [];
  let nextNumber = 0;

  beforeAll(async () => {
    prisma = new PrismaService();
    await prisma.$connect();
    repository = new PrismaOrderRepository(prisma, () => 0); // siempre la primera firma libre
  });
  afterAll(async () => {
    for (const id of campaignIds) await deleteCampaignCascade(prisma, id);
    await prisma.$disconnect();
  });

  async function createEvent(wallet: string | null, currency: "USDT_BEP20" | "USDC_BEP20" = "USDT_BEP20") {
    const campaign = await prisma.campaign.create({ data: { name: `C ${Math.random()}`, description: "d", currency, rules: "r", status: "ACTIVA" } });
    campaignIds.push(campaign.id);
    return prisma.event.create({
      data: {
        campaignId: campaign.id, name: "E", prizeDescription: "p", eventDate: new Date(Date.now() + 30 * 86400_000),
        selectionMethod: "BLOCKCHAIN", digitCount: 4, maxBuyersPerNumber: 1, numberPrice: 2, status: "ACTIVA", receivingWalletAddress: wallet,
      },
    });
  }
  async function reserve(eventId: string, currency: "USDT_BEP20" | "USDC_BEP20" = "USDT_BEP20", count = 2) {
    const numbers = Array.from({ length: count }, () => ++nextNumber);
    const result = await repository.reserveOrder({
      eventId, numbers, maxBuyersPerNumber: 1, publicName: "X", whatsapp: "+1", telegram: null, unitPrice: 2, currency,
      expiresAt: new Date(Date.now() + 15 * 60_000), ip: null, userAgent: null,
    });
    if (result.status !== "created") throw new Error("no se pudo reservar");
    return result.order;
  }

  let WALLET_A: string;
  let WALLET_B: string;
  beforeEach(() => { WALLET_A = newWallet(); WALLET_B = newWallet(); });

  it("asigna total + firma de 4 decimales cuando el evento tiene wallet receptora", async () => {
    const event = await createEvent(WALLET_A);
    const order = await reserve(event.id);
    expect(order.totalValue).toBe(4);
    expect(order.payableAmount).toBe(4.0001);
  });

  it("sin wallet receptora no hay monto firmado", async () => {
    const event = await createEvent(null);
    expect((await reserve(event.id)).payableAmount).toBeNull();
  });

  it("dos órdenes abiertas con el mismo total y la misma wallet+token reciben montos distintos, aun siendo de campañas distintas", async () => {
    const e1 = await createEvent(WALLET_A);
    const e2 = await createEvent(WALLET_A);
    const o1 = await reserve(e1.id);
    const o2 = await reserve(e2.id);
    expect(o1.payableAmount).not.toBe(o2.payableAmount);
  });

  it("otra wallet o token puede repetir el mismo monto", async () => {
    const e1 = await createEvent(WALLET_A);
    const e2 = await createEvent(WALLET_B);
    const e3 = await createEvent(WALLET_A, "USDC_BEP20");
    const a = (await reserve(e1.id)).payableAmount;
    const b = (await reserve(e2.id)).payableAmount;
    const c = (await reserve(e3.id, "USDC_BEP20")).payableAmount;
    expect(new Set([a, b, c]).size).toBe(1);
  });

  it("enfriamiento: el monto de una orden cerrada NO se reutiliza hasta pasadas 24 h del vencimiento de su reserva (un pago tardío no puede aprobar a otra persona)", async () => {
    const e1 = await createEvent(WALLET_B);
    const first = await reserve(e1.id);
    await prisma.order.update({ where: { id: first.id }, data: { status: "EXPIRADA", expiresAt: new Date(Date.now() - 60_000) } });
    const e2 = await createEvent(WALLET_B);
    const second = await reserve(e2.id);
    expect(second.payableAmount).not.toBe(first.payableAmount);
  });

  it("pasado el enfriamiento, el monto vuelve a estar disponible, también en otra campaña", async () => {
    const e1 = await createEvent(WALLET_B);
    const first = await reserve(e1.id);
    await prisma.order.update({ where: { id: first.id }, data: { status: "EXPIRADA", expiresAt: new Date(Date.now() - 25 * 3600_000) } });
    const e2 = await createEvent(WALLET_B);
    expect((await reserve(e2.id)).payableAmount).toBe(first.payableAmount);
  });

  it("el enfriamiento es configurable con PAYABLE_AMOUNT_COOLDOWN_HOURS", async () => {
    process.env.PAYABLE_AMOUNT_COOLDOWN_HOURS = "1";
    try {
      const e1 = await createEvent(WALLET_B);
      const first = await reserve(e1.id);
      await prisma.order.update({ where: { id: first.id }, data: { status: "EXPIRADA", expiresAt: new Date(Date.now() - 2 * 3600_000) } });
      const e2 = await createEvent(WALLET_B);
      expect((await reserve(e2.id)).payableAmount).toBe(first.payableAmount);
    } finally {
      delete process.env.PAYABLE_AMOUNT_COOLDOWN_HOURS;
    }
  });

  it("findClosedOrdersWithAmount encuentra la orden vencida con ese monto (para explicar el pago tardío)", async () => {
    const { PrismaPaymentWatcherRepository } = await import("../../payments/infrastructure/prisma-payment-watcher.repository");
    const watcherRepo = new PrismaPaymentWatcherRepository(prisma);
    const e1 = await createEvent(WALLET_B);
    const first = await reserve(e1.id);
    await prisma.order.update({ where: { id: first.id }, data: { status: "EXPIRADA", expiresAt: new Date(Date.now() - 60_000) } });
    const found = await watcherRepo.findClosedOrdersWithAmount(WALLET_B, "USDT_BEP20", first.payableAmount!.toFixed(4), new Date(Date.now() - 86400_000));
    expect(found.map((o) => o.orderId)).toEqual([first.id]);
    expect(await watcherRepo.findClosedOrdersWithAmount(WALLET_A, "USDT_BEP20", first.payableAmount!.toFixed(4), new Date(Date.now() - 86400_000))).toEqual([]);
  });

  it("reservas simultáneas nunca comparten monto", async () => {
    const event = await createEvent(WALLET_A);
    const orders = await Promise.all(Array.from({ length: 8 }, () => reserve(event.id)));
    expect(new Set(orders.map((o) => o.payableAmount)).size).toBe(8);
  });
});
