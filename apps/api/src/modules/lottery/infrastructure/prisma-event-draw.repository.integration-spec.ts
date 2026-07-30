import { PrismaService } from "../../../core/prisma/prisma.service";
import { PrismaEventDrawRepository } from "./prisma-event-draw.repository";

describe("PrismaEventDrawRepository (integración)", () => {
  let prisma: PrismaService;
  let repository: PrismaEventDrawRepository;
  let campaignId: string;

  beforeAll(async () => {
    prisma = new PrismaService();
    await prisma.$connect();
    repository = new PrismaEventDrawRepository(prisma);

    const campaign = await prisma.campaign.create({
      data: { name: "Campaña sorteo integración", description: "desc", currency: "USDT_BEP20", rules: "reglas" },
    });
    campaignId = campaign.id;
  });

  afterAll(async () => {
    const events = await prisma.event.findMany({ where: { campaignId }, select: { id: true } });
    await prisma.order.deleteMany({ where: { eventId: { in: events.map((e) => e.id) } } }).catch(() => undefined);
    await prisma.campaign.delete({ where: { id: campaignId } }).catch(() => undefined);
    await prisma.$disconnect();
  });

  async function createActiveBlockchainEvent() {
    return prisma.event.create({
      data: {
        campaignId,
        name: `Evento sorteo ${Date.now()}-${Math.floor(Math.random() * 1e6)}`,
        prizeDescription: "100 USDT",
        eventDate: new Date(Date.now() - 60_000),
        selectionMethod: "BLOCKCHAIN",
        digitCount: 2,
        maxBuyersPerNumber: 3,
        numberPrice: 1,
        status: "ACTIVA",
        receivingWalletAddress: "0xWallet0000000000000000000000000000000",
      },
    });
  }

  it("claimAttempt crea la fila en el primer intento y devuelve true", async () => {
    const event = await createActiveBlockchainEvent();

    const claimed = await repository.claimAttempt(event.id, new Date());

    expect(claimed).toBe(true);
    const draw = await prisma.eventDraw.findUnique({ where: { eventId: event.id } });
    expect(draw).not.toBeNull();
    expect(draw!.status).toBe("SIN_GANADOR_REINTENTANDO");
  });

  it("claimAttempt devuelve false si ya fue reclamado y el horizonte de claim no venció", async () => {
    const event = await createActiveBlockchainEvent();
    await repository.claimAttempt(event.id, new Date());

    const second = await repository.claimAttempt(event.id, new Date());

    expect(second).toBe(false);
  });

  it("claimAttempt devuelve true de nuevo una vez que nextAttemptAt ya pasó", async () => {
    const event = await createActiveBlockchainEvent();
    await repository.claimAttempt(event.id, new Date());
    await repository.rescheduleWithoutProgress(event.id, new Date(Date.now() - 1000));

    const claimed = await repository.claimAttempt(event.id, new Date());

    expect(claimed).toBe(true);
  });

  it("claimAttempt devuelve false si el sorteo ya está COMPLETADO", async () => {
    const event = await createActiveBlockchainEvent();
    await repository.claimAttempt(event.id, new Date());
    await repository.completeDraw(event.id, {
      winningNumber: "07", blockNumber: 111n, blockHash: "0xhash", sha256Hash: "0xdigest",
      lotteryName: null, officialUrl: null, screenshotUrl: null, enteredByUserId: null, winnerOrderIds: [],
    });

    const claimed = await repository.claimAttempt(event.id, new Date());

    expect(claimed).toBe(false);
  });

  it("recordFailedAttempt incrementa attemptCount y guarda la evidencia del bloque", async () => {
    const event = await createActiveBlockchainEvent();
    await repository.claimAttempt(event.id, new Date());

    await repository.recordFailedAttempt(
      event.id,
      { blockNumber: 123456789n, blockHash: "0xdeadbeef", computedNumber: "42" },
      new Date(Date.now() + 20 * 60_000),
    );

    const draw = await repository.findByEventId(event.id);
    expect(draw!.attemptCount).toBe(1);
    expect(draw!.winningNumber).toBe("42");
    expect(draw!.status).toBe("SIN_GANADOR_REINTENTANDO");
  });

  it("no filtra blockNumber como BigInt hacia el objeto de dominio, ni rompe JSON.stringify", async () => {
    const event = await createActiveBlockchainEvent();
    await repository.claimAttempt(event.id, new Date());
    await repository.recordFailedAttempt(
      event.id,
      { blockNumber: 123456789n, blockHash: "0xdeadbeef", computedNumber: "42" },
      new Date(Date.now() + 20 * 60_000),
    );

    const draw = await repository.findByEventId(event.id);

    expect(typeof draw!.blockNumber).toBe("string");
    expect(draw!.blockNumber).toBe("123456789");
    expect(() => JSON.stringify(draw)).not.toThrow();
  });

  it("completeDraw marca COMPLETADO y crea una fila EventDrawWinner por cada orden ganadora", async () => {
    const event = await createActiveBlockchainEvent();
    await repository.claimAttempt(event.id, new Date());
    const order1 = await prisma.order.create({
      data: {
        eventId: event.id, publicName: "Ana", whatsapp: "+50688887777", quantity: 1, unitPrice: 1, totalValue: 1,
        currency: "USDT_BEP20", status: "APROBADA", expiresAt: new Date(Date.now() + 15 * 60_000),
      },
    });
    const order2 = await prisma.order.create({
      data: {
        eventId: event.id, publicName: "Beto", whatsapp: "+50688887778", quantity: 1, unitPrice: 1, totalValue: 1,
        currency: "USDT_BEP20", status: "APROBADA", expiresAt: new Date(Date.now() + 15 * 60_000),
      },
    });

    await repository.completeDraw(event.id, {
      winningNumber: "07", blockNumber: 999n, blockHash: "0xwinner", sha256Hash: "0xdigest",
      lotteryName: null, officialUrl: null, screenshotUrl: null, enteredByUserId: null, winnerOrderIds: [order1.id, order2.id],
    });

    const draw = await repository.findByEventId(event.id);
    expect(draw!.status).toBe("COMPLETADO");
    expect(draw!.winners.map((w) => w.orderId).sort()).toEqual([order1.id, order2.id].sort());
  });

  it("completeDraw con cero ganadores marca COMPLETADO sin filas EventDrawWinner", async () => {
    const event = await createActiveBlockchainEvent();
    await repository.claimAttempt(event.id, new Date());

    await repository.completeDraw(event.id, {
      winningNumber: "99", blockNumber: 999n, blockHash: "0xwinner", sha256Hash: "0xdigest",
      lotteryName: "Lotería Nacional", officialUrl: "https://loterianacional.example/resultados", screenshotUrl: null, enteredByUserId: "admin-1", winnerOrderIds: [],
    });

    const draw = await repository.findByEventId(event.id);
    expect(draw!.status).toBe("COMPLETADO");
    expect(draw!.winners).toEqual([]);
  });

  it("PRUEBA DE CONCURRENCIA REAL: 10 claimAttempt simultáneos para el mismo evento — exactamente 1 debe tener éxito", async () => {
    const event = await createActiveBlockchainEvent();
    const now = new Date();

    const results = await Promise.all(Array.from({ length: 10 }, () => repository.claimAttempt(event.id, now)));

    expect(results.filter((r) => r === true)).toHaveLength(1);
    expect(results.filter((r) => r === false)).toHaveLength(9);
    const draws = await prisma.eventDraw.findMany({ where: { eventId: event.id } });
    expect(draws).toHaveLength(1);
  });

  it("ensureExistsForManualEntry crea la fila LOTTERY solo si no existe, es idempotente", async () => {
    const event = await createActiveBlockchainEvent(); // método/nombre reutilizado solo por la fixture, el method real que se guarda es LOTTERY

    await repository.ensureExistsForManualEntry(event.id);
    await repository.ensureExistsForManualEntry(event.id);

    const draw = await prisma.eventDraw.findUnique({ where: { eventId: event.id } });
    expect(draw).not.toBeNull();
    expect(draw!.method).toBe("LOTTERY");
    const count = await prisma.eventDraw.count({ where: { eventId: event.id } });
    expect(count).toBe(1);
  });
});
