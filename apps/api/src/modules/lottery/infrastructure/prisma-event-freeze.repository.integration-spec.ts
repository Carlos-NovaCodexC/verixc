import { PrismaService } from "../../../core/prisma/prisma.service";
import { deleteCampaignCascade } from "../../../test-support/cleanup";
import { hashFrozenNumbers } from "../domain/draw-rule-ab";
import { PrismaEventFreezeRepository } from "./prisma-event-freeze.repository";

describe("PrismaEventFreezeRepository (integración)", () => {
  let prisma: PrismaService;
  let repository: PrismaEventFreezeRepository;
  let campaignId: string;
  const FREEZE_AT = new Date("2027-01-01T19:50:00Z");
  const params = { freezeAt: FREEZE_AT, closeAt: new Date("2027-01-01T18:00:00Z"), lateFreeze: false };

  beforeAll(async () => {
    prisma = new PrismaService();
    await prisma.$connect();
    repository = new PrismaEventFreezeRepository(prisma);
    campaignId = (await prisma.campaign.create({
      data: { name: "Campaña freeze", description: "d", currency: "USDT_BEP20", rules: "r", status: "ACTIVA" },
    })).id;
  });

  afterAll(async () => {
    await deleteCampaignCascade(prisma, campaignId);
    await prisma.$disconnect();
  });

  async function createEvent(drawRuleVersion = 2, eventDate = new Date("2027-01-01T20:00:00Z")) {
    return prisma.event.create({
      data: {
        campaignId, name: `Evento freeze ${Math.random()}`, prizeDescription: "p", eventDate, selectionMethod: "BLOCKCHAIN",
        digitCount: 3, maxBuyersPerNumber: 2, numberPrice: 1, status: "ACTIVA", drawRuleVersion,
      },
    });
  }

  async function createOrder(eventId: string, status: string, numbers: number[], extra: Record<string, unknown> = {}) {
    return prisma.order.create({
      data: {
        eventId, publicName: "X", whatsapp: "+1", quantity: numbers.length, unitPrice: 1, totalValue: numbers.length,
        currency: "USDT_BEP20", status: status as never, expiresAt: new Date(Date.now() + 60_000),
        numbers: { create: numbers.map((number) => ({ eventId, number })) }, ...extra,
      },
    });
  }

  it("lista ordenada y sin repetidos de los números APROBADOS (un número con 2 compradores cuenta una vez), con su SHA256", async () => {
    const event = await createEvent();
    await createOrder(event.id, "APROBADA", [42, 7], { approvedAt: new Date("2027-01-01T10:00:00Z") });
    await createOrder(event.id, "APROBADA", [7, 100], { approvedAt: new Date("2027-01-01T11:00:00Z") });

    const freeze = await repository.freeze(event.id, params);

    expect(freeze.numbers).toEqual([7, 42, 100]);
    expect(freeze.numbersSha256).toBe(hashFrozenNumbers([7, 42, 100]));
    expect(freeze.approvedOrdersCount).toBe(2);
    expect(freeze.excludedOrdersCount).toBe(0);
    expect(freeze.lateFreeze).toBe(false);
  });

  it("deja 0 órdenes en verificación: RESERVADA->EXPIRADA; en verificación/revisión/rechazada con hash -> EXCLUIDA_DEVOLUCION", async () => {
    const event = await createEvent();
    const approved = await createOrder(event.id, "APROBADA", [1], { approvedAt: new Date("2027-01-01T10:00:00Z") });
    const reserved = await createOrder(event.id, "RESERVADA", [2]);
    const verifying = await createOrder(event.id, "PAGO_EN_VERIFICACION", [3], { paymentTxHash: "0x" + "1".repeat(64) });
    const review = await createOrder(event.id, "REQUIERE_REVISION", [4], { paymentTxHash: "0x" + "2".repeat(64) });
    const rejectedWithHash = await createOrder(event.id, "RECHAZADA", [5], { paymentTxHash: "0x" + "3".repeat(64) });
    const rejectedNoHash = await createOrder(event.id, "RECHAZADA", [6]);
    const cancelled = await createOrder(event.id, "CANCELADA", [8]);

    const freeze = await repository.freeze(event.id, params);

    const status = async (id: string) => (await prisma.order.findUniqueOrThrow({ where: { id } })).status;
    expect(await status(approved.id)).toBe("APROBADA");
    expect(await status(reserved.id)).toBe("EXPIRADA");
    expect(await status(verifying.id)).toBe("EXCLUIDA_DEVOLUCION");
    expect(await status(review.id)).toBe("EXCLUIDA_DEVOLUCION");
    expect(await status(rejectedWithHash.id)).toBe("EXCLUIDA_DEVOLUCION");
    expect(await status(rejectedNoHash.id)).toBe("RECHAZADA");
    expect(await status(cancelled.id)).toBe("CANCELADA");
    expect(freeze.numbers).toEqual([1]);
    expect(freeze.excludedOrdersCount).toBe(3);
    const inVerification = await prisma.order.count({
      where: { eventId: event.id, status: { in: ["PAGO_EN_VERIFICACION", "REQUIERE_REVISION", "RESERVADA"] } },
    });
    expect(inVerification).toBe(0);
  });

  it("una orden aprobada DESPUÉS de la hora de congelamiento no entra a la lista y va a devoluciones", async () => {
    const event = await createEvent();
    await createOrder(event.id, "APROBADA", [10], { approvedAt: new Date("2027-01-01T10:00:00Z") });
    const late = await createOrder(event.id, "APROBADA", [20], { approvedAt: new Date("2027-01-01T19:55:00Z") });

    const freeze = await repository.freeze(event.id, { ...params, lateFreeze: true });

    expect(freeze.numbers).toEqual([10]);
    expect(freeze.lateFreeze).toBe(true);
    expect((await prisma.order.findUniqueOrThrow({ where: { id: late.id } })).status).toBe("EXCLUIDA_DEVOLUCION");
  });

  it("es idempotente: un segundo freeze devuelve el mismo congelamiento y no vuelve a tocar órdenes", async () => {
    const event = await createEvent();
    await createOrder(event.id, "APROBADA", [5], { approvedAt: new Date("2027-01-01T10:00:00Z") });
    const first = await repository.freeze(event.id, params);
    await createOrder(event.id, "PAGO_EN_VERIFICACION", [9]);
    const second = await repository.freeze(event.id, params);
    expect(second.id).toBe(first.id);
    expect(second.numbers).toEqual([5]);
  });

  it("evento sin ventas: lista vacía", async () => {
    const event = await createEvent();
    const freeze = await repository.freeze(event.id, params);
    expect(freeze.numbers).toEqual([]);
    expect(freeze.approvedOrdersCount).toBe(0);
  });

  it("findEventIdsDueForFreeze: solo regla A+B, ACTIVA, a T-10 min o más tarde y sin congelar", async () => {
    const due = await createEvent(2, new Date(Date.now() + 5 * 60_000)); // T-10 ya pasó
    const notYet = await createEvent(2, new Date(Date.now() + 60 * 60_000));
    const legacy = await createEvent(1, new Date(Date.now() + 5 * 60_000));
    const already = await createEvent(2, new Date(Date.now() + 5 * 60_000));
    await repository.freeze(already.id, { ...params, freezeAt: new Date(already.eventDate.getTime() - 10 * 60_000) });

    const ids = await repository.findEventIdsDueForFreeze(new Date());
    expect(ids).toContain(due.id);
    expect(ids).not.toContain(notYet.id);
    expect(ids).not.toContain(legacy.id);
    expect(ids).not.toContain(already.id);
  });
});
