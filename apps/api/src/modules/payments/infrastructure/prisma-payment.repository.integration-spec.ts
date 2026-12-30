import { PrismaService } from "../../../core/prisma/prisma.service";
import { PrismaPaymentRepository } from "./prisma-payment.repository";

describe("PrismaPaymentRepository (integración)", () => {
  let prisma: PrismaService;
  let repository: PrismaPaymentRepository;
  let campaignId: string;
  let eventId: string;

  beforeAll(async () => {
    prisma = new PrismaService();
    await prisma.$connect();
    repository = new PrismaPaymentRepository(prisma);

    const campaign = await prisma.campaign.create({
      data: { name: "Campaña pagos", description: "desc", currency: "USDT_BEP20", rules: "reglas" },
    });
    campaignId = campaign.id;
    const event = await prisma.event.create({
      data: {
        campaignId, name: "Evento pagos", prizeDescription: "100 USDT",
        eventDate: new Date("2026-12-01T20:00:00Z"), selectionMethod: "BLOCKCHAIN",
        digitCount: 2, maxBuyersPerNumber: 5, numberPrice: 2,
        receivingWalletAddress: "0xWallet0000000000000000000000000000000",
      },
    });
    eventId = event.id;
  });

  afterAll(async () => {
    // Order.eventId -> Event es onDelete: Restrict (a diferencia de
    // Campaign -> Event, que sí cascada) — borrar la Campaign directo deja
    // las Orders huérfanas en silencio (el .catch() se comía el error) y
    // filtra datos de una corrida a la siguiente, causando colisiones con
    // los hashes literales usados en los tests. Se borran las Orders del
    // evento primero (OrderNumber cascada desde Order).
    await prisma.order.deleteMany({ where: { eventId } }).catch(() => undefined);
    await prisma.campaign.delete({ where: { id: campaignId } }).catch(() => undefined);
    await prisma.$disconnect();
  });

  async function createOrder(overrides: Partial<{ status: string }> = {}) {
    return prisma.order.create({
      data: {
        eventId, publicName: "Ana", whatsapp: "+1", quantity: 1, unitPrice: 2, totalValue: 2,
        currency: "USDT_BEP20", status: (overrides.status ?? "RESERVADA") as never,
        expiresAt: new Date(Date.now() + 15 * 60_000),
      },
    });
  }

  it("incrementa paymentSubmissionAttempts y devuelve el nuevo conteo", async () => {
    const order = await createOrder();
    expect(await repository.incrementSubmissionAttempts(order.id)).toBe(1);
    expect(await repository.incrementSubmissionAttempts(order.id)).toBe(2);
  });

  it("recordPaymentSubmission guarda el hash y pasa a PAGO_EN_VERIFICACION", async () => {
    const order = await createOrder();
    const result = await repository.recordPaymentSubmission(order.id, "0xhash-unico-1");
    expect(result).toEqual({ status: "recorded" });
    const updated = await prisma.order.findUniqueOrThrow({ where: { id: order.id } });
    expect(updated.status).toBe("PAGO_EN_VERIFICACION");
    expect(updated.paymentTxHash).toBe("0xhash-unico-1");
    expect(updated.paymentSubmittedAt).not.toBeNull();
  });

  it("recordLatePaymentSubmission: una orden EXPIRADA con evento activo y sin congelamiento pasa a PAGO_EN_VERIFICACION", async () => {
    await prisma.event.update({ where: { id: eventId }, data: { status: "ACTIVA" } });
    const order = await createOrder({ status: "EXPIRADA" });
    const hash = "0x" + "9".repeat(63) + "1";
    expect(await repository.recordLatePaymentSubmission(order.id, hash)).toEqual({ status: "recorded" });
    expect((await prisma.order.findUniqueOrThrow({ where: { id: order.id } })).status).toBe("PAGO_EN_VERIFICACION");
  });

  it("recordLatePaymentSubmission: si el evento ya está congelado, NO admite el pago de la orden vencida", async () => {
    const frozenEvent = await prisma.event.create({
      data: {
        campaignId, name: "Congelado", prizeDescription: "p", eventDate: new Date(Date.now() + 86400_000), selectionMethod: "BLOCKCHAIN",
        digitCount: 2, maxBuyersPerNumber: 5, numberPrice: 2, receivingWalletAddress: "0xWallet0000000000000000000000000000000",
      },
    });
    await prisma.eventFreeze.create({ data: { eventId: frozenEvent.id, freezeAt: new Date(), closeAt: new Date(), numbers: [], numbersSha256: "x", approvedOrdersCount: 0, excludedOrdersCount: 0 } });
    const order = await prisma.order.create({
      data: { eventId: frozenEvent.id, publicName: "A", whatsapp: "+1", quantity: 1, unitPrice: 2, totalValue: 2, currency: "USDT_BEP20", status: "EXPIRADA", expiresAt: new Date() },
    });
    expect(await repository.recordLatePaymentSubmission(order.id, "0x" + "8".repeat(64))).toEqual({ status: "order-not-submittable" });
    await prisma.order.delete({ where: { id: order.id } });
  });

  describe("approveReviewedPayment: números tomados (QA E5)", () => {
    async function orderWithNumber(status: string, number: number, expiresAt = new Date(Date.now() + 15 * 60_000)) {
      return prisma.order.create({
        data: {
          eventId, publicName: "A", whatsapp: "+1", quantity: 1, unitPrice: 2, totalValue: 2, currency: "USDT_BEP20", status: status as never, expiresAt,
          numbers: { create: [{ eventId, number }] },
        },
      });
    }

    it("aprueba cuando el número sigue libre (maxBuyersPerNumber lo permite)", async () => {
      const order = await orderWithNumber("REQUIERE_REVISION", 71);
      expect(await repository.approveReviewedPayment(order.id, "ok")).toEqual({ status: "approved" });
      const row = await prisma.order.findUniqueOrThrow({ where: { id: order.id } });
      expect(row.status).toBe("APROBADA");
      expect(row.approvedAt).not.toBeNull();
    });

    it("si el número ya lo tomaron otras personas hasta el máximo: no aprueba y pasa a EXCLUIDA_DEVOLUCION con nota", async () => {
      await prisma.event.update({ where: { id: eventId }, data: { maxBuyersPerNumber: 1 } });
      const late = await orderWithNumber("REQUIERE_REVISION", 72);
      await orderWithNumber("APROBADA", 72);
      const result = await repository.approveReviewedPayment(late.id, null);
      expect(result).toEqual({ status: "numbers-taken", numbers: [72] });
      const row = await prisma.order.findUniqueOrThrow({ where: { id: late.id } });
      expect(row.status).toBe("EXCLUIDA_DEVOLUCION");
      expect(row.staffReviewNote).toMatch(/72/);
      await prisma.event.update({ where: { id: eventId }, data: { maxBuyersPerNumber: 5 } });
    });

    it("una orden que ya no es revisable devuelve not-reviewable", async () => {
      const order = await orderWithNumber("APROBADA", 73);
      expect(await repository.approveReviewedPayment(order.id, null)).toEqual({ status: "not-reviewable" });
    });
  });

  it("recordPaymentSubmission devuelve duplicate-hash si el hash ya fue usado por OTRA orden", async () => {
    const orderA = await createOrder();
    const orderB = await createOrder();
    await repository.recordPaymentSubmission(orderA.id, "0xhash-duplicado");
    const result = await repository.recordPaymentSubmission(orderB.id, "0xhash-duplicado");
    expect(result).toEqual({ status: "duplicate-hash" });
    const untouchedB = await prisma.order.findUniqueOrThrow({ where: { id: orderB.id } });
    expect(untouchedB.status).toBe("RESERVADA");
  });

  it("finalizePaymentDecision persiste el resultado y paymentValidatedAt", async () => {
    const order = await createOrder({ status: "PAGO_EN_VERIFICACION" });
    await repository.finalizePaymentDecision(order.id, {
      status: "APROBADA",
      paymentAmountReceived: "2.000000000000000000",
      paymentTokenContract: "0xToken0000000000000000000000000000000",
      paymentBlockNumber: 123n,
    });
    const updated = await prisma.order.findUniqueOrThrow({ where: { id: order.id } });
    expect(updated.status).toBe("APROBADA");
    expect(updated.paymentValidatedAt).not.toBeNull();
    expect(Number(updated.paymentAmountReceived)).toBe(2);
    expect(updated.paymentBlockNumber).toBe(123n);
  });

  it("finalizePaymentDecision persiste el motivo de rechazo/revisión automático cuando se provee", async () => {
    const order = await createOrder({ status: "PAGO_EN_VERIFICACION" });
    await repository.finalizePaymentDecision(order.id, { status: "RECHAZADA", rejectionReason: "wallet-incorrecta" });
    const updated = await prisma.order.findUniqueOrThrow({ where: { id: order.id } });
    expect(updated.status).toBe("RECHAZADA");
    expect(updated.paymentRejectionReason).toBe("wallet-incorrecta");
  });

  it("reviewPayment aplica un override manual con nota", async () => {
    const order = await createOrder({ status: "REQUIERE_REVISION" });
    await repository.reviewPayment(order.id, "RECHAZADA", "duplicado detectado manualmente");
    const updated = await prisma.order.findUniqueOrThrow({ where: { id: order.id } });
    expect(updated.status).toBe("RECHAZADA");
    expect(updated.staffReviewNote).toBe("duplicado detectado manualmente");
  });

  it("listReviewQueue agrupa REQUIERE_REVISION, RECHAZADA reciente, y PAGO_EN_VERIFICACION atascada", async () => {
    const requiresReview = await createOrder({ status: "REQUIERE_REVISION" });
    const rejected = await createOrder({ status: "RECHAZADA" });
    const staleOrder = await createOrder({ status: "PAGO_EN_VERIFICACION" });
    await prisma.order.update({
      where: { id: staleOrder.id },
      data: { paymentSubmittedAt: new Date(Date.now() - 15 * 60_000) }, // 15 min > umbral de 10 min
    });
    const freshOrder = await createOrder({ status: "PAGO_EN_VERIFICACION" });
    await prisma.order.update({
      where: { id: freshOrder.id },
      data: { paymentSubmittedAt: new Date(Date.now() - 1 * 60_000) }, // 1 min, no atascada todavía
    });

    const queue = await repository.listReviewQueue(new Date());

    expect(queue.requiresReview.map((r) => r.orderId)).toContain(requiresReview.id);
    expect(queue.recentlyRejected.map((r) => r.orderId)).toContain(rejected.id);
    expect(queue.stalePendingVerification.map((r) => r.orderId)).toContain(staleOrder.id);
    expect(queue.stalePendingVerification.map((r) => r.orderId)).not.toContain(freshOrder.id);
  });

  it("getPaymentStatus devuelve el estado de pago actual de la orden", async () => {
    const order = await createOrder({ status: "PAGO_EN_VERIFICACION" });
    await repository.finalizePaymentDecision(order.id, {
      status: "APROBADA", paymentAmountReceived: "2.500000000000000000",
    });
    const status = await repository.getPaymentStatus(order.id);
    expect(status).toEqual({
      orderStatus: "APROBADA", paymentTxHash: null, paymentAmountReceived: 2.5, payableAmount: null, excessAmount: null,
      staffReviewNote: null, paymentRejectionReason: null,
      receivingWalletAddress: "0xWallet0000000000000000000000000000000",
    });
  });

  it("getPaymentStatus incluye el motivo automático de rechazo cuando existe", async () => {
    const order = await createOrder({ status: "PAGO_EN_VERIFICACION" });
    await repository.finalizePaymentDecision(order.id, { status: "RECHAZADA", rejectionReason: "hash-duplicado" });
    const status = await repository.getPaymentStatus(order.id);
    expect(status.paymentRejectionReason).toBe("hash-duplicado");
  });

  describe("guardas de estado frente al congelamiento (E3)", () => {
    it("finalizePaymentDecision APROBADA guarda approvedAt y devuelve true", async () => {
      const order = await createOrder({ status: "PAGO_EN_VERIFICACION" });
      const applied = await repository.finalizePaymentDecision(order.id, { status: "APROBADA" });
      expect(applied).toBe(true);
      const updated = await prisma.order.findUniqueOrThrow({ where: { id: order.id } });
      expect(updated.status).toBe("APROBADA");
      expect(updated.approvedAt).not.toBeNull();
    });

    it("finalizePaymentDecision NO revive una orden ya EXCLUIDA_DEVOLUCION (devuelve false)", async () => {
      const order = await createOrder({ status: "EXCLUIDA_DEVOLUCION" });
      const applied = await repository.finalizePaymentDecision(order.id, { status: "APROBADA" });
      expect(applied).toBe(false);
      const untouched = await prisma.order.findUniqueOrThrow({ where: { id: order.id } });
      expect(untouched.status).toBe("EXCLUIDA_DEVOLUCION");
      expect(untouched.approvedAt).toBeNull();
    });

    it("reviewPayment APROBADA guarda approvedAt; sobre EXCLUIDA_DEVOLUCION no hace nada (false)", async () => {
      const ok = await createOrder({ status: "REQUIERE_REVISION" });
      expect(await repository.reviewPayment(ok.id, "APROBADA", null)).toBe(true);
      expect((await prisma.order.findUniqueOrThrow({ where: { id: ok.id } })).approvedAt).not.toBeNull();

      const excluded = await createOrder({ status: "EXCLUIDA_DEVOLUCION" });
      expect(await repository.reviewPayment(excluded.id, "APROBADA", "tarde")).toBe(false);
      expect((await prisma.order.findUniqueOrThrow({ where: { id: excluded.id } })).status).toBe("EXCLUIDA_DEVOLUCION");
    });

    it("recordPaymentSubmission sobre una orden EXCLUIDA_DEVOLUCION devuelve order-not-submittable y no la modifica", async () => {
      const excluded = await createOrder({ status: "EXCLUIDA_DEVOLUCION" });
      const result = await repository.recordPaymentSubmission(excluded.id, "0xhash-excluida-1");
      expect(result).toEqual({ status: "order-not-submittable" });
      const untouched = await prisma.order.findUniqueOrThrow({ where: { id: excluded.id } });
      expect(untouched.status).toBe("EXCLUIDA_DEVOLUCION");
      expect(untouched.paymentTxHash).toBeNull();
    });
  });
});
