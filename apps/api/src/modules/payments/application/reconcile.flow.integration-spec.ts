import Decimal from "decimal.js";
import { PrismaService } from "../../../core/prisma/prisma.service";
import { deleteCampaignCascade } from "../../../test-support/cleanup";
import { PrismaEventFreezeRepository } from "../../lottery/infrastructure/prisma-event-freeze.repository";
import { PrismaOrderRepository } from "../../orders/infrastructure/prisma-order.repository";
import { PrismaPaymentWatcherRepository } from "../infrastructure/prisma-payment-watcher.repository";
import { PrismaPaymentRepository } from "../infrastructure/prisma-payment.repository";
import { ReconcileIncomingTransfersUseCase } from "./reconcile-incoming-transfers.use-case";

const TOKEN = "0x55d398326f99059fF775485246999027B3197955";

/** Reserva real -> monto firmado -> el vigilante (RPC simulado) ve la transferencia -> la orden queda aprobada sola. */
describe("Vigilante de pagos: flujo con base real", () => {
  let prisma: PrismaService;
  let campaignId: string;
  let eventId: string;
  const wallet = "0x" + Math.floor(Math.random() * 1e15).toString(16).padStart(40, "0");
  const hashes: string[] = [];
  let seq = 0;
  const newHash = () => { const h = "0xwflow" + String(++seq).padStart(58, "0"); hashes.push(h); return h; };

  beforeAll(async () => {
    process.env.BSC_NETWORK = "testnet";
    process.env.BSC_USDT_CONTRACT_ADDRESS_TESTNET = TOKEN;
    prisma = new PrismaService();
    await prisma.$connect();
    campaignId = (await prisma.campaign.create({ data: { name: "C vigilante", description: "d", currency: "USDT_BEP20", rules: "r", status: "ACTIVA" } })).id;
    eventId = (await prisma.event.create({
      data: {
        campaignId, name: "E", prizeDescription: "p", eventDate: new Date(Date.now() + 30 * 86400_000), selectionMethod: "BLOCKCHAIN",
        digitCount: 4, maxBuyersPerNumber: 1, numberPrice: 2, status: "ACTIVA", receivingWalletAddress: wallet, drawRuleVersion: 2,
      },
    })).id;
  });
  afterAll(async () => {
    await deleteCampaignCascade(prisma, campaignId);
    await prisma.incomingTransfer.deleteMany({ where: { txHash: { in: hashes } } });
    await prisma.$disconnect();
  });

  async function reserve(numbers: number[]) {
    const repo = new PrismaOrderRepository(prisma, () => 0.3);
    const result = await repo.reserveOrder({
      eventId, numbers, maxBuyersPerNumber: 1, publicName: "Ana", whatsapp: "+1", telegram: null, unitPrice: 2, currency: "USDT_BEP20",
      expiresAt: new Date(Date.now() + 15 * 60_000), ip: null, userAgent: null,
    });
    if (result.status !== "created") throw new Error("reserva fallida");
    return result.order;
  }

  function build(transfers: { txHash: string; amount: string; logIndex?: number }[]) {
    const scan = {
      kind: "ok", fromBlock: 1n, toBlock: 50n, crossChecked: true, calls: { ankr: 2, chainstack: 2 },
      transfers: transfers.map((t) => ({
        txHash: t.txHash, logIndex: t.logIndex ?? 0, tokenContract: TOKEN, from: "0x" + "9".repeat(40), to: wallet,
        amount: new Decimal(t.amount), blockNumber: 40n, blockTimestamp: Math.floor(Date.now() / 1000) + 5,
      })),
    };
    const audit = { execute: jest.fn() };
    const notification = { sendSecurityAlert: jest.fn() };
    const useCase = new ReconcileIncomingTransfersUseCase(
      new PrismaPaymentWatcherRepository(prisma), new PrismaPaymentRepository(prisma),
      { scanIncomingTransfers: jest.fn().mockResolvedValue(scan) } as never, audit as never, notification as never,
    );
    return { useCase, audit };
  }

  it("pago con el monto exacto: la orden pasa a APROBADA sola, con hash, bloque y approvedAt", async () => {
    const order = await reserve([101, 102]);
    expect(order.payableAmount).not.toBeNull();
    const hash = newHash();
    const { useCase } = build([{ txHash: hash, amount: order.payableAmount!.toFixed(4) }]);

    const result = await useCase.execute();
    expect(result).toMatchObject({ status: "ok", matched: 1 });
    const row = await prisma.order.findUniqueOrThrow({ where: { id: order.id } });
    expect(row.status).toBe("APROBADA");
    expect(row.paymentTxHash).toBe(hash);
    expect(row.paymentBlockNumber).toBe(40n);
    expect(row.approvedAt).not.toBeNull();
    expect(row.excessAmount).toBeNull();

    // Repetir el ciclo con la misma transferencia no hace nada más (idempotente).
    const again = await build([{ txHash: hash, amount: order.payableAmount!.toFixed(4) }]).useCase.execute();
    expect(again).toMatchObject({ status: "idle" }); // ya no hay órdenes abiertas
  });

  it("monto distinto: la orden sigue reservada y la transferencia queda huérfana para el operador", async () => {
    const order = await reserve([201, 202]);
    const hash = newHash();
    const { useCase } = build([{ txHash: hash, amount: "4.5" }]);
    expect(await useCase.execute()).toMatchObject({ matched: 0, orphans: 1 });
    expect((await prisma.order.findUniqueOrThrow({ where: { id: order.id } })).status).toBe("RESERVADA");
    expect(await prisma.incomingTransfer.findFirst({ where: { txHash: hash } })).toMatchObject({ status: "ORPHAN", orderId: null });
    await prisma.order.update({ where: { id: order.id }, data: { status: "CANCELADA" } });
  });

  it("orden que el congelamiento ya excluyó: el pago tardío NO la revive (queda huérfano)", async () => {
    const order = await reserve([301, 302]);
    await prisma.order.update({ where: { id: order.id }, data: { status: "EXCLUIDA_DEVOLUCION" } });
    const { useCase } = build([{ txHash: newHash(), amount: order.payableAmount!.toFixed(4) }]);
    await useCase.execute();
    expect((await prisma.order.findUniqueOrThrow({ where: { id: order.id } })).status).toBe("EXCLUIDA_DEVOLUCION");
  });

  it("carrera con el congelamiento: un pago auto-aprobado después de T-10 se excluye a devolución", async () => {
    const order = await reserve([401, 402]);
    const { useCase } = build([{ txHash: newHash(), amount: order.payableAmount!.toFixed(4) }]);
    await useCase.execute(); // aprobada ahora
    const now = Date.now();
    // El evento sigue en el futuro: la hora de congelamiento coherente con su fecha queda más tarde que la aprobación,
    // así que se lleva la aprobación a "después de T-10".
    const event = await prisma.event.findUniqueOrThrow({ where: { id: eventId } });
    const freezeAt = new Date(event.eventDate.getTime() - 10 * 60_000);
    await prisma.order.update({ where: { id: order.id }, data: { approvedAt: new Date(freezeAt.getTime() + 60_000) } });
    const freeze = await new PrismaEventFreezeRepository(prisma).freeze(eventId, {
      freezeAt, closeAt: new Date(now - 3600_000), lateFreeze: false,
    });
    expect(freeze.excludedOrdersCount).toBeGreaterThanOrEqual(1);
    expect((await prisma.order.findUniqueOrThrow({ where: { id: order.id } })).status).toBe("EXCLUIDA_DEVOLUCION");
  });
});
