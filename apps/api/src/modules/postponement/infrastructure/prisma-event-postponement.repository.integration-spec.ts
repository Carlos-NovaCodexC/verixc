import { PrismaService } from "../../../core/prisma/prisma.service";
import { deleteCampaignCascade } from "../../../test-support/cleanup";
import { PrismaEventFreezeRepository } from "../../lottery/infrastructure/prisma-event-freeze.repository";
import { computeSalesTimeline } from "../../lottery/domain/draw-rule-ab";
import { PostponementRuleError } from "../domain/postponement";
import { PrismaEventPostponementRepository } from "./prisma-event-postponement.repository";

const DAY = 86_400_000;

describe("PrismaEventPostponementRepository", () => {
  let prisma: PrismaService;
  let repository: PrismaEventPostponementRepository;
  let freezeRepository: PrismaEventFreezeRepository;
  const campaignIds: string[] = [];
  let actorId: string;

  beforeAll(async () => {
    prisma = new PrismaService();
    await prisma.$connect();
    repository = new PrismaEventPostponementRepository(prisma);
    freezeRepository = new PrismaEventFreezeRepository(prisma);
    actorId = "actor-test";
  });
  afterAll(async () => {
    for (const id of campaignIds) await deleteCampaignCascade(prisma, id);
    await prisma.$disconnect();
  });

  async function createEvent(daysAhead = 10, patch: Record<string, unknown> = {}) {
    const campaign = await prisma.campaign.create({ data: { name: `C ${Math.random()}`, description: "d", currency: "USDT_BEP20", rules: "r", status: "ACTIVA" } });
    campaignIds.push(campaign.id);
    return prisma.event.create({
      data: {
        campaignId: campaign.id, name: "E", prizeDescription: "p", eventDate: new Date(Date.now() + daysAhead * DAY),
        selectionMethod: "BLOCKCHAIN", digitCount: 4, maxBuyersPerNumber: 1, numberPrice: 2, status: "ACTIVA",
        drawRuleVersion: 2, salesCutoffMinutes: 120, receivingWalletAddress: "0x" + "1".repeat(40), ...patch,
      },
    });
  }
  async function approvedOrder(eventId: string, number: number) {
    return prisma.order.create({
      data: {
        eventId, publicName: "X", whatsapp: "+57 300", quantity: 1, unitPrice: 2, totalValue: 2, currency: "USDT_BEP20",
        status: "APROBADA", expiresAt: new Date(), approvedAt: new Date(), numbers: { create: [{ number, eventId }] },
      },
    });
  }

  describe("postpone", () => {
    it("cambia la fecha, registra el aplazamiento y lo deja consultable", async () => {
      const event = await createEvent();
      const newDate = new Date(event.eventDate.getTime() + 7 * DAY);
      const result = await repository.postpone({ eventId: event.id, newDate, reason: "No se vendieron todos los números", actorUserId: actorId, now: new Date() });
      expect(result.previousDate.getTime()).toBe(event.eventDate.getTime());
      expect(result.newDate.getTime()).toBe(newDate.getTime());
      expect((await prisma.event.findUniqueOrThrow({ where: { id: event.id } })).eventDate.getTime()).toBe(newDate.getTime());
      const list = await repository.listByEvent(event.id);
      expect(list).toHaveLength(1);
      expect(list[0].reason).toBe("No se vendieron todos los números");
    });

    it("permite posponer varias veces, siempre hacia adelante", async () => {
      const event = await createEvent();
      const d1 = new Date(event.eventDate.getTime() + DAY);
      const d2 = new Date(event.eventDate.getTime() + 2 * DAY);
      await repository.postpone({ eventId: event.id, newDate: d1, reason: "Primer aplazamiento", actorUserId: actorId, now: new Date() });
      await repository.postpone({ eventId: event.id, newDate: d2, reason: "Segundo aplazamiento", actorUserId: actorId, now: new Date() });
      await expect(repository.postpone({ eventId: event.id, newDate: d1, reason: "Intento de adelantar", actorUserId: actorId, now: new Date() })).rejects.toBeInstanceOf(PostponementRuleError);
      expect(await repository.listByEvent(event.id)).toHaveLength(2);
    });

    it("rechaza si la lista ya está congelada, sin cambiar nada", async () => {
      const event = await createEvent(1);
      const { closeAt, freezeAt } = computeSalesTimeline(event.eventDate, event.salesCutoffMinutes);
      await prisma.eventFreeze.create({ data: { eventId: event.id, freezeAt, closeAt, numbers: [], numbersSha256: "x", approvedOrdersCount: 0, excludedOrdersCount: 0 } });
      await expect(
        repository.postpone({ eventId: event.id, newDate: new Date(event.eventDate.getTime() + DAY), reason: "Tarde para posponer", actorUserId: actorId, now: new Date() }),
      ).rejects.toMatchObject({ kind: "conflict" });
      expect((await prisma.event.findUniqueOrThrow({ where: { id: event.id } })).eventDate.getTime()).toBe(event.eventDate.getTime());
    });

    it("rechaza evento inexistente", async () => {
      await expect(
        repository.postpone({ eventId: "00000000-0000-0000-0000-000000000000", newDate: new Date(Date.now() + DAY), reason: "Motivo suficiente", actorUserId: actorId, now: new Date() }),
      ).rejects.toMatchObject({ kind: "conflict" });
    });

    it("carrera con el congelamiento: nunca queda un congelamiento que no corresponda a la fecha vigente", async () => {
      // El evento está a 5 minutos del sorteo: ya es hora de congelar. Solo uno de los dos puede ganar.
      const event = await createEvent(0, { eventDate: new Date(Date.now() + 14 * 60_000) });
      const { closeAt, freezeAt } = computeSalesTimeline(event.eventDate, event.salesCutoffMinutes);
      // Posponer sigue permitido hasta T−10 (aquí faltan 4 min para T−10).
      const outcomes = await Promise.allSettled([
        repository.postpone({ eventId: event.id, newDate: new Date(event.eventDate.getTime() + DAY), reason: "Carrera con el congelamiento", actorUserId: actorId, now: new Date() }),
        freezeRepository.freeze(event.id, { freezeAt, closeAt, lateFreeze: false }),
      ]);
      const fresh = await prisma.event.findUniqueOrThrow({ where: { id: event.id }, include: { freeze: true } });
      if (fresh.freeze) {
        expect(fresh.freeze.freezeAt.getTime()).toBe(fresh.eventDate.getTime() - 10 * 60_000);
      }
      expect(outcomes.some((o) => o.status === "fulfilled")).toBe(true);
    });
  });

  describe("requestRefund", () => {
    async function postponed() {
      const event = await createEvent();
      await repository.postpone({ eventId: event.id, newDate: new Date(event.eventDate.getTime() + DAY), reason: "Motivo suficiente", actorUserId: actorId, now: new Date() });
      return event;
    }

    it("pasa la orden aprobada a la cola de devoluciones, libera sus números y deja nota", async () => {
      const event = await postponed();
      const order = await approvedOrder(event.id, 7);
      const result = await repository.requestRefund({ accessToken: order.accessToken, now: new Date() });
      expect(result).toMatchObject({ orderId: order.id, eventId: event.id });
      const fresh = await prisma.order.findUniqueOrThrow({ where: { id: order.id } });
      expect(fresh.status).toBe("EXCLUIDA_DEVOLUCION");
      expect(fresh.staffReviewNote).toMatch(/devoluci/i);
    });

    it("no permite pedirla si el sorteo no fue pospuesto", async () => {
      const event = await createEvent();
      const order = await approvedOrder(event.id, 8);
      await expect(repository.requestRefund({ accessToken: order.accessToken, now: new Date() })).rejects.toMatchObject({ kind: "conflict" });
      expect((await prisma.order.findUniqueOrThrow({ where: { id: order.id } })).status).toBe("APROBADA");
    });

    it("no permite pedirla con la lista congelada ni pedirla dos veces; token desconocido = no encontrada", async () => {
      const event = await postponed();
      const order = await approvedOrder(event.id, 9);
      await repository.requestRefund({ accessToken: order.accessToken, now: new Date() });
      await expect(repository.requestRefund({ accessToken: order.accessToken, now: new Date() })).rejects.toMatchObject({ kind: "conflict" });
      const other = await approvedOrder(event.id, 10);
      const { closeAt, freezeAt } = computeSalesTimeline(event.eventDate, event.salesCutoffMinutes);
      await prisma.eventFreeze.create({ data: { eventId: event.id, freezeAt, closeAt, numbers: [10], numbersSha256: "x", approvedOrdersCount: 1, excludedOrdersCount: 0 } });
      await expect(repository.requestRefund({ accessToken: other.accessToken, now: new Date() })).rejects.toMatchObject({ kind: "conflict" });
      await expect(repository.requestRefund({ accessToken: "no-existe", now: new Date() })).resolves.toBeNull();
    });
  });
});
