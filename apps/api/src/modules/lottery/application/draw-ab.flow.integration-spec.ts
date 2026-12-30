import { createHash } from "crypto";
import { PrismaService } from "../../../core/prisma/prisma.service";
import { deleteCampaignCascade } from "../../../test-support/cleanup";
import { PrismaEventRepository } from "../../campaigns/infrastructure/prisma-event.repository";
import { PrismaOrderRepository } from "../../orders/infrastructure/prisma-order.repository";
import { PrismaEventDrawRepository } from "../infrastructure/prisma-event-draw.repository";
import { PrismaEventFreezeRepository } from "../infrastructure/prisma-event-freeze.repository";
import { FinalizeEventDrawUseCase } from "./finalize-event-draw.use-case";
import { FreezeEventUseCase } from "./freeze-event.use-case";
import { RunEventDrawAbUseCase } from "./run-event-draw-ab.use-case";

/**
 * Flujo completo de la regla A+B contra la base real (proveedores RPC simulados):
 * órdenes -> congelamiento -> sorteo -> ganador, comparado con un cálculo hecho "a mano" e independiente.
 */
describe("Regla A+B: congelamiento + sorteo (integración)", () => {
  let prisma: PrismaService;
  let campaignId: string;
  const T = new Date("2027-01-01T20:00:00Z");
  const BLOCK_HASH = "0x" + "ab12".repeat(16);

  beforeAll(async () => {
    prisma = new PrismaService();
    await prisma.$connect();
    campaignId = (await prisma.campaign.create({
      data: { name: "Campaña A+B", description: "d", currency: "USDT_BEP20", rules: "r", status: "ACTIVA" },
    })).id;
  });
  afterAll(async () => {
    await deleteCampaignCascade(prisma, campaignId);
    await prisma.$disconnect();
  });

  async function createEvent() {
    return prisma.event.create({
      data: {
        campaignId, name: `E ${Math.random()}`, prizeDescription: "p", eventDate: T, selectionMethod: "BLOCKCHAIN",
        digitCount: 3, maxBuyersPerNumber: 2, numberPrice: 1, salesCutoffMinutes: 120, status: "ACTIVA", drawRuleVersion: 2,
      },
    });
  }
  async function createOrder(eventId: string, status: string, numbers: number[], extra: Record<string, unknown> = {}) {
    return prisma.order.create({
      data: {
        eventId, publicName: "Comprador", whatsapp: "+1", quantity: numbers.length, unitPrice: 1, totalValue: numbers.length,
        currency: "USDT_BEP20", status: status as never, expiresAt: new Date(T.getTime() + 3600_000),
        numbers: { create: numbers.map((number) => ({ eventId, number })) }, ...extra,
      },
    });
  }

  function build(block: unknown) {
    const eventRepository = new PrismaEventRepository(prisma);
    const orderRepository = new PrismaOrderRepository(prisma);
    const drawRepository = new PrismaEventDrawRepository(prisma);
    const freezeRepository = new PrismaEventFreezeRepository(prisma);
    const audit = { execute: jest.fn() };
    const report = { execute: jest.fn().mockResolvedValue({ status: "pendiente_cierre_ventas" }) };
    const freezeEvent = new FreezeEventUseCase(eventRepository, freezeRepository, audit as never, report as never);
    const finalize = new FinalizeEventDrawUseCase(drawRepository, orderRepository, eventRepository, audit as never);
    const rpc = { findDrawBlock: jest.fn().mockResolvedValue(block) };
    const run = new RunEventDrawAbUseCase(drawRepository, eventRepository, freezeRepository, freezeEvent, rpc as never, finalize, audit as never);
    return { run, freezeEvent, rpc, audit };
  }

  const confirmed = { kind: "confirmed", blockNumber: 777n, blockHash: BLOCK_HASH, blockTimestamp: new Date(T.getTime() + 2000), crossChecked: true };

  it("congela a T-10, sortea y el ganador coincide con el cálculo independiente (SHA256 mod N sobre la lista ordenada)", async () => {
    const event = await createEvent();
    const winnerOrder = await createOrder(event.id, "APROBADA", [500], { approvedAt: new Date(T.getTime() - 5 * 3600_000) });
    await createOrder(event.id, "APROBADA", [12, 345], { approvedAt: new Date(T.getTime() - 4 * 3600_000) });
    await createOrder(event.id, "APROBADA", [345, 999], { approvedAt: new Date(T.getTime() - 3 * 3600_000) });
    const pending = await createOrder(event.id, "PAGO_EN_VERIFICACION", [7], { paymentTxHash: "0x" + "5".repeat(64) });
    const { run, freezeEvent } = build(confirmed);

    expect(await freezeEvent.execute(event.id, new Date(T.getTime() - 11 * 60_000))).toBeNull(); // aún no es T-10
    const freeze = await freezeEvent.execute(event.id, new Date(T.getTime() - 10 * 60_000 + 5_000));
    expect(freeze?.numbers).toEqual([12, 345, 500, 999]);
    expect((await prisma.order.findUniqueOrThrow({ where: { id: pending.id } })).status).toBe("EXCLUIDA_DEVOLUCION");

    await run.execute(event.id, new Date(T.getTime() + 30_000));

    // Cálculo independiente: BigInt(sha256(hash+eventId)) mod 4
    const digest = createHash("sha256").update(BLOCK_HASH.toLowerCase() + event.id).digest("hex");
    const index = Number(BigInt("0x" + digest) % 4n);
    const expectedNumber = [12, 345, 500, 999][index];

    const draw = await prisma.eventDraw.findUniqueOrThrow({ where: { eventId: event.id } });
    expect(draw.status).toBe("COMPLETADO");
    expect(draw.winningNumber).toBe(String(expectedNumber).padStart(3, "0"));
    expect(draw.winnerIndex).toBe(index);
    expect(draw.soldNumbersCount).toBe(4);
    expect(draw.blockFinalized).toBe(true);
    expect(draw.crossChecked).toBe(true);
    expect((await prisma.event.findUniqueOrThrow({ where: { id: event.id } })).status).toBe("FINALIZADA");
    void winnerOrder;
  });

  it("no hay ventas: cancela el evento sin consultar la cadena", async () => {
    const event = await createEvent();
    const { run, rpc } = build(confirmed);
    await run.execute(event.id, new Date(T.getTime() + 30_000));
    expect((await prisma.event.findUniqueOrThrow({ where: { id: event.id } })).status).toBe("CANCELADA");
    expect(rpc.findDrawBlock).not.toHaveBeenCalled();
    expect(await prisma.eventDraw.findUnique({ where: { eventId: event.id } })).toBeNull();
  });

  it("servidor caído en T: congela tarde (lateFreeze) y sortea igual; un pago aprobado después de T-10 no entra", async () => {
    const event = await createEvent();
    await createOrder(event.id, "APROBADA", [10], { approvedAt: new Date(T.getTime() - 3 * 3600_000) });
    await createOrder(event.id, "APROBADA", [20], { approvedAt: new Date(T.getTime() - 5 * 60_000) }); // aprobada tras T-10
    const { run } = build(confirmed);

    await run.execute(event.id, new Date(T.getTime() + 60_000));

    const freeze = await prisma.eventFreeze.findUniqueOrThrow({ where: { eventId: event.id } });
    expect(freeze.lateFreeze).toBe(true);
    expect(freeze.numbers).toEqual([10]);
    const draw = await prisma.eventDraw.findUniqueOrThrow({ where: { eventId: event.id } });
    expect(draw.winningNumber).toBe("010");
  });

  it("anomalía entre proveedores: no sortea, reprograma; luego el mismo bloque confirma y se completa", async () => {
    const event = await createEvent();
    await createOrder(event.id, "APROBADA", [33], { approvedAt: new Date(T.getTime() - 3 * 3600_000) });
    const first = build({ kind: "anomaly", ankrSummary: "a", chainstackSummary: "b" });
    const t0 = new Date(T.getTime() + 30_000);
    await first.run.execute(event.id, t0);
    const pendingDraw = await prisma.eventDraw.findUniqueOrThrow({ where: { eventId: event.id } });
    expect(pendingDraw.status).not.toBe("COMPLETADO");
    expect(pendingDraw.winningNumber).toBeNull();

    // Antes de la hora de reintento no se vuelve a intentar.
    const second = build(confirmed);
    await second.run.execute(event.id, new Date(t0.getTime() + 10_000));
    expect(second.rpc.findDrawBlock).not.toHaveBeenCalled();

    await second.run.execute(event.id, new Date(t0.getTime() + 90_000));
    expect((await prisma.eventDraw.findUniqueOrThrow({ where: { eventId: event.id } })).winningNumber).toBe("033");
  });
});
