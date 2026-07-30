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
    // Order.eventId -> Event es onDelete: Restrict — borrar la Campaign
    // directo deja las Orders huérfanas en silencio (el .catch() se comía
    // el error) y filtra datos de una corrida a la siguiente. Mismo patrón
    // ya corregido en prisma-payment.repository.integration-spec.ts
    // (Módulo 4, Tarea 7) — este archivo no lo tenía.
    await prisma.order.deleteMany({ where: { eventId } }).catch(() => undefined);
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

  // Hallazgo real del checkpoint manual de Módulo 4 (2026-07-30): una vez
  // que Order.paymentBlockNumber queda seteado (cualquier pago validado
  // contra la blockchain, aprobado o no), GET /orders/:accessToken y
  // GET /events/:eventId/orders (panel admin) tiraban 500 real —
  // "TypeError: Do not know how to serialize a BigInt" — porque
  // toDomainOrder() hacía un spread crudo de la fila de Prisma sin filtrar
  // los campos de pago, que el dominio Order (Tarea 3 de Módulo 4)
  // deliberadamente no declara. El frontend mostraba "No se encontró la
  // orden" para CUALQUIER error, no solo 404, ocultando que era un 500.
  it("no filtra paymentBlockNumber (bigint) hacia el objeto de dominio, ni rompe JSON.stringify, una vez que el pago fue validado on-chain", async () => {
    // Hash único por corrida — evita colisionar con la columna @unique si
    // una corrida anterior falló antes de llegar al reset de abajo.
    const uniqueHash = `0xblocknumber-leak-test-${orderId}`;
    try {
      await prisma.order.update({
        where: { id: orderId },
        data: { status: "APROBADA", paymentBlockNumber: 123456789n, paymentTxHash: uniqueHash },
      });

      const byToken = await repository.findByAccessToken((await repository.findById(orderId))!.accessToken);
      const byEvent = await repository.listByEvent(eventId);
      const foundByEvent = byEvent.find((o) => o.id === orderId);

      expect(byToken).not.toHaveProperty("paymentBlockNumber");
      expect(foundByEvent).not.toHaveProperty("paymentBlockNumber");
      expect(() => JSON.stringify(byToken)).not.toThrow();
      expect(() => JSON.stringify(foundByEvent)).not.toThrow();
    } finally {
      await prisma.order.update({
        where: { id: orderId },
        data: { status: "RESERVADA", paymentBlockNumber: null, paymentTxHash: null },
      });
    }
  });

  it("existsApprovedByEvent es false sin órdenes APROBADA, true con al menos una", async () => {
    expect(await repository.existsApprovedByEvent(eventId)).toBe(false);

    await prisma.order.update({ where: { id: orderId }, data: { status: "APROBADA" } });
    expect(await repository.existsApprovedByEvent(eventId)).toBe(true);

    await prisma.order.update({ where: { id: orderId }, data: { status: "RESERVADA" } });
  });

  it("findApprovedByEventAndNumber solo devuelve órdenes APROBADA con ese número exacto", async () => {
    await prisma.order.update({ where: { id: orderId }, data: { status: "APROBADA" } });

    const winners = await repository.findApprovedByEventAndNumber(eventId, 42);
    expect(winners.map((o) => o.id)).toEqual([orderId]);

    const noOne = await repository.findApprovedByEventAndNumber(eventId, 999);
    expect(noOne).toEqual([]);

    await prisma.order.update({ where: { id: orderId }, data: { status: "RESERVADA" } });
  });

  it("findApprovedByEventAndNumber devuelve varias órdenes cuando varias compraron el mismo número (maxBuyersPerNumber)", async () => {
    const second = await prisma.order.create({
      data: {
        eventId, publicName: "Beto", whatsapp: "+50688887778", quantity: 1, unitPrice: 2, totalValue: 2,
        currency: "USDT_BEP20", status: "APROBADA", expiresAt: new Date(Date.now() + 15 * 60_000),
        numbers: { create: [{ eventId, number: 42 }] },
      },
    });
    await prisma.order.update({ where: { id: orderId }, data: { status: "APROBADA" } });

    const winners = await repository.findApprovedByEventAndNumber(eventId, 42);

    expect(winners.map((o) => o.id).sort()).toEqual([orderId, second.id].sort());

    await prisma.order.update({ where: { id: orderId }, data: { status: "RESERVADA" } });
    await prisma.order.delete({ where: { id: second.id } });
  });
});

describe("PrismaOrderRepository.reserveOrder", () => {
  let prisma: PrismaService;
  let repository: PrismaOrderRepository;
  let campaignId: string;
  let eventId: string;

  beforeAll(async () => {
    prisma = new PrismaService();
    await prisma.$connect();
    repository = new PrismaOrderRepository(prisma);

    const campaign = await prisma.campaign.create({
      data: { name: "Campaña reserva", description: "desc", currency: "USDT_BEP20", rules: "reglas" },
    });
    campaignId = campaign.id;
  });

  afterAll(async () => {
    // Mismo fix que el describe anterior — este bloque crea varios eventos
    // (uno por test, vía createEvent()) bajo la misma campaña, así que hay
    // que borrar las Orders de TODOS esos eventos antes de la Campaign.
    const events = await prisma.event.findMany({ where: { campaignId }, select: { id: true } });
    await prisma.order.deleteMany({ where: { eventId: { in: events.map((e) => e.id) } } }).catch(() => undefined);
    await prisma.campaign.delete({ where: { id: campaignId } }).catch(() => undefined);
    await prisma.$disconnect();
  });

  async function createEvent(maxBuyersPerNumber: number) {
    return prisma.event.create({
      data: {
        campaignId,
        name: `Evento reserva ${Date.now()}-${Math.floor(Math.random() * 1e6)}`,
        prizeDescription: "100 USDT",
        eventDate: new Date("2026-12-01T20:00:00Z"),
        selectionMethod: "BLOCKCHAIN",
        digitCount: 3,
        maxBuyersPerNumber,
        numberPrice: 2,
      },
    });
  }

  function baseInput(eventId: string, numbers: number[], maxBuyersPerNumber: number) {
    return {
      eventId,
      numbers,
      maxBuyersPerNumber,
      publicName: "Ana",
      whatsapp: "+50688887777",
      telegram: null,
      email: null,
      unitPrice: 2,
      currency: "USDT_BEP20" as const,
      expiresAt: new Date(Date.now() + 15 * 60_000),
      ip: null,
      userAgent: null,
    };
  }

  it("crea la orden y sus números cuando hay cupo disponible", async () => {
    const event = await createEvent(1);
    const result = await repository.reserveOrder(baseInput(event.id, [10, 11], 1));
    expect(result.status).toBe("created");
    if (result.status === "created") {
      expect(result.order.numbers.map((n) => n.number).sort()).toEqual([10, 11]);
    }
  });

  it("rechaza sin escribir nada si algún número ya está en su límite", async () => {
    const event = await createEvent(1);
    const first = await repository.reserveOrder(baseInput(event.id, [20], 1));
    expect(first.status).toBe("created");

    const second = await repository.reserveOrder(baseInput(event.id, [20, 21], 1));
    expect(second).toEqual({ status: "unavailable", numbers: [20] });

    const rows = await repository.listNumbersByEvent(event.id);
    expect(rows.filter((r) => r.number === 21)).toHaveLength(0);
  });

  it("permite repetición de números hasta maxBuyersPerNumber, y bloquea al llegar al límite", async () => {
    const event = await createEvent(2);
    const first = await repository.reserveOrder(baseInput(event.id, [30], 2));
    expect(first.status).toBe("created");
    const second = await repository.reserveOrder(baseInput(event.id, [30], 2));
    expect(second.status).toBe("created");
    const third = await repository.reserveOrder(baseInput(event.id, [30], 2));
    expect(third).toEqual({ status: "unavailable", numbers: [30] });
  });

  it("PRUEBA DE CONCURRENCIA REAL: 10 reservas simultáneas del mismo número con maxBuyersPerNumber=1 — exactamente 1 debe tener éxito", async () => {
    const event = await createEvent(1);

    const results = await Promise.all(
      Array.from({ length: 10 }, () => repository.reserveOrder(baseInput(event.id, [77], 1))),
    );

    const created = results.filter((r) => r.status === "created");
    const unavailable = results.filter((r) => r.status === "unavailable");
    expect(created).toHaveLength(1);
    expect(unavailable).toHaveLength(9);

    const rows = await repository.listNumbersByEvent(event.id);
    expect(rows.filter((r) => r.number === 77)).toHaveLength(1);
  });
});
