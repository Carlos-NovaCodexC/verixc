import { PrismaService } from "../../../core/prisma/prisma.service";
import { deleteCampaignCascade } from "../../../test-support/cleanup";
import { PrismaPaymentWatcherRepository } from "./prisma-payment-watcher.repository";

describe("PrismaPaymentWatcherRepository (integración)", () => {
  let prisma: PrismaService;
  let repo: PrismaPaymentWatcherRepository;
  let campaignId: string;
  let eventId: string;
  const WALLET = "0x" + "ab".repeat(20);

  beforeAll(async () => {
    prisma = new PrismaService();
    await prisma.$connect();
    repo = new PrismaPaymentWatcherRepository(prisma);
    campaignId = (await prisma.campaign.create({ data: { name: "C watcher", description: "d", currency: "USDT_BEP20", rules: "r", status: "ACTIVA" } })).id;
    eventId = (await prisma.event.create({
      data: {
        campaignId, name: "E", prizeDescription: "p", eventDate: new Date(Date.now() + 30 * 86400_000), selectionMethod: "BLOCKCHAIN",
        digitCount: 3, maxBuyersPerNumber: 1, numberPrice: 1, status: "ACTIVA", receivingWalletAddress: WALLET,
      },
    })).id;
  });
  afterAll(async () => {
    await deleteCampaignCascade(prisma, campaignId);
    await prisma.incomingTransfer.deleteMany({ where: { txHash: { startsWith: "0xwatchertest" } } });
    await prisma.$disconnect();
  });

  async function order(status: string, expiresAt: Date, payableAmount: string | null) {
    return prisma.order.create({
      data: {
        eventId, publicName: "X", whatsapp: "+1", quantity: 1, unitPrice: 1, totalValue: 1, currency: "USDT_BEP20", status: status as never,
        expiresAt, payableAmount, numbers: { create: [{ eventId, number: Math.floor(Math.random() * 1e6) }] },
      },
    });
  }

  it("findOpenSignedOrders: solo órdenes con monto firmado, reservadas vigentes o en verificación", async () => {
    const now = new Date();
    const open = await order("RESERVADA", new Date(now.getTime() + 60_000), "1.0042");
    const verifying = await order("PAGO_EN_VERIFICACION", new Date(now.getTime() - 60_000), "1.0043");
    const expired = await order("RESERVADA", new Date(now.getTime() - 60_000), "1.0044");
    const unsigned = await order("RESERVADA", new Date(now.getTime() + 60_000), null);
    const approved = await order("APROBADA", new Date(now.getTime() + 60_000), "1.0045");
    const ids = (await repo.findOpenSignedOrders(now)).map((o) => o.orderId);
    expect(ids).toEqual(expect.arrayContaining([open.id, verifying.id]));
    for (const excluded of [expired, unsigned, approved]) expect(ids).not.toContain(excluded.id);
    const found = (await repo.findOpenSignedOrders(now)).find((o) => o.orderId === open.id)!;
    expect(found).toMatchObject({ wallet: WALLET, currency: "USDT_BEP20", payableAmount: 1.0042, totalValue: 1 });
  });

  it("cursor: null al inicio, guarda y actualiza", async () => {
    await prisma.paymentWatcherState.deleteMany();
    expect(await repo.getCursor()).toBeNull();
    await repo.setCursor(100n);
    await repo.setCursor(250n);
    expect(await repo.getCursor()).toBe(250n);
  });

  it("transferencias entrantes: única por (hash, logIndex), idempotente y huérfanas listables", async () => {
    const rec = {
      txHash: "0xWatcherTest" + "1".repeat(20), logIndex: 4, tokenContract: "0xt", toAddress: WALLET, fromAddress: "0xf",
      amount: "4.5", blockNumber: 9n, status: "ORPHAN" as const, orderId: null, note: "n",
    };
    expect(await repo.hasIncoming(rec.txHash, 4)).toBe(false);
    expect(await repo.saveIncoming(rec)).toBe(true);
    expect(await repo.saveIncoming(rec)).toBe(false);
    expect(await repo.hasIncoming(rec.txHash, 4)).toBe(true);
    expect((await repo.listOrphans(500)).some((o) => o.txHash === rec.txHash.toLowerCase())).toBe(true);
  });

  it("uso mensual: acumula por proveedor y avisa del tope una sola vez", async () => {
    const month = "2099-01";
    expect(await repo.addUsage(month, "ankr", 2)).toBe(2);
    expect(await repo.addUsage(month, "ankr", 3)).toBe(5);
    expect((await repo.getUsage(month)).find((u) => u.provider === "ankr")?.calls).toBe(5);
    expect(await repo.markCapAlerted(month, "ankr")).toBe(true);
    expect(await repo.markCapAlerted(month, "ankr")).toBe(false);
    await prisma.rpcUsage.deleteMany({ where: { month } });
  });
});
