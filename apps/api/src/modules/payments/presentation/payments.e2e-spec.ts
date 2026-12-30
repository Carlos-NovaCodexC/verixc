import { Test } from "@nestjs/testing";
import { INestApplication, ValidationPipe } from "@nestjs/common";
import request from "supertest";
import { Role } from "@verixc/shared";
import { AppModule, GlobalThrottlerGuard } from "../../../app.module";
import { AccessTokenService } from "../../auth/infrastructure/access-token.service";
import { PrismaService } from "../../../core/prisma/prisma.service";
import { ANKR_PROVIDER_CLIENT, CHAINSTACK_PROVIDER_CLIENT } from "../infrastructure/bsc-rpc.client";
import { RawTransferLookup } from "../infrastructure/bsc-provider.client";
import Decimal from "decimal.js";

const WALLET = "0x1234567890123456789012345678901234567890";
const TOKEN = "0x55d398326f99059fF775485246999027B3197955";

function confirmedLookup(overrides: Partial<Extract<RawTransferLookup, { found: true; blockIsFinal: true }>> = {}): RawTransferLookup {
  return { found: true, blockIsFinal: true, blockNumber: 100n, to: WALLET, tokenContract: TOKEN, amount: new Decimal("2"), ...overrides };
}

describe("Payments (e2e)", () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let accessTokenService: AccessTokenService;
  let superAdminToken: string;
  let superAdminUserId: string;
  let operatorToken: string;
  let mockAnkr: { getTransfer: jest.Mock };
  let mockChainstack: { getTransfer: jest.Mock };
  const createdCampaignIds: string[] = [];
  const createdEventIds: string[] = [];

  beforeAll(async () => {
    mockAnkr = { getTransfer: jest.fn() };
    mockChainstack = { getTransfer: jest.fn() };

    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(ANKR_PROVIDER_CLIENT).useValue(mockAnkr)
      .overrideProvider(CHAINSTACK_PROVIDER_CLIENT).useValue(mockChainstack)
      // El límite de 5/min por IP se prueba aparte; aquí varios casos comparten IP.
      .overrideProvider(GlobalThrottlerGuard).useValue({ canActivate: () => true })
      .compile();

    app = moduleRef.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    await app.init();

    accessTokenService = moduleRef.get(AccessTokenService);
    prisma = moduleRef.get(PrismaService);

    const superAdminUser = await prisma.user.create({
      data: { email: `super-admin-pagos-e2e-${Date.now()}@verixc.local`, passwordHash: "irrelevante", role: "SUPER_ADMIN" },
    });
    superAdminUserId = superAdminUser.id;
    superAdminToken = accessTokenService.sign({ sub: superAdminUserId, role: Role.SUPER_ADMIN });
    operatorToken = accessTokenService.sign({ sub: "operator-1", role: Role.OPERATOR });

    process.env.BSC_USDT_CONTRACT_ADDRESS_TESTNET = TOKEN;
    process.env.BSC_NETWORK = "testnet";
  });

  afterAll(async () => {
    // `Order.eventId -> Event` es `onDelete: Restrict` — hay que borrar las
    // Orders antes que las Campaigns (que en cascada borrarían los Events),
    // o la limpieza falla en silencio y deja filas huérfanas con los
    // `paymentTxHash` hardcodeados de los tests, que colisionan (columna
    // `@unique`) en la siguiente corrida.
    await prisma.order.deleteMany({ where: { eventId: { in: createdEventIds } } }).catch(() => undefined);
    await prisma.campaign.deleteMany({ where: { id: { in: createdCampaignIds } } }).catch(() => undefined);
    await prisma.user.deleteMany({ where: { id: superAdminUserId } }).catch(() => undefined);
    await app.close();
  });

  async function createCampaignEventOrder(overrides: { maxBuyersPerNumber?: number } = {}) {
    const campaign = await prisma.campaign.create({
      data: { name: `Campaña pagos e2e ${Date.now()}`, description: "desc", currency: "USDT_BEP20", rules: "reglas", status: "ACTIVA" },
    });
    createdCampaignIds.push(campaign.id);
    const event = await prisma.event.create({
      data: {
        campaignId: campaign.id, name: "Evento pagos e2e", prizeDescription: "100 USDT",
        eventDate: new Date(Date.now() + 30 * 24 * 3600 * 1000), selectionMethod: "BLOCKCHAIN",
        digitCount: 2, maxBuyersPerNumber: overrides.maxBuyersPerNumber ?? 5, numberPrice: 2,
        receivingWalletAddress: WALLET, status: "ACTIVA",
      },
    });
    createdEventIds.push(event.id);
    const order = await prisma.order.create({
      data: {
        eventId: event.id, publicName: "Ana", whatsapp: "+1", quantity: 1, unitPrice: 2, totalValue: 2,
        currency: "USDT_BEP20", status: "RESERVADA", expiresAt: new Date(Date.now() + 15 * 60_000),
      },
    });
    return { campaign, event, order };
  }

  it.each(["0xabc", "no-es-un-hash", "0x" + "g".repeat(64), "0x" + "a".repeat(63)])(
    "rechaza un txHash con formato inválido %p (400)",
    async (txHash) => {
      const res = await request(app.getHttpServer()).post("/orders/cualquier-token/payment").send({ txHash });
      expect(res.status).toBe(400);
    },
  );

  it("camino dorado: envía un hash válido y la orden queda APROBADA", async () => {
    const { order } = await createCampaignEventOrder();
    mockAnkr.getTransfer.mockResolvedValue(confirmedLookup());
    mockChainstack.getTransfer.mockResolvedValue(confirmedLookup());

    const res = await request(app.getHttpServer())
      .post(`/orders/${order.accessToken}/payment`)
      .send({ txHash: "0x" + "a".repeat(64) });

    expect(res.status).toBe(201);
    expect(res.body.orderStatus).toBe("APROBADA");
  });

  it("rechaza un hash ya usado por otra orden (unicidad global)", async () => {
    const { order: orderA } = await createCampaignEventOrder();
    const { order: orderB } = await createCampaignEventOrder();
    mockAnkr.getTransfer.mockResolvedValue(confirmedLookup());
    mockChainstack.getTransfer.mockResolvedValue(confirmedLookup());
    const sharedHash = "0x" + "b".repeat(64);

    const first = await request(app.getHttpServer()).post(`/orders/${orderA.accessToken}/payment`).send({ txHash: sharedHash });
    expect(first.status).toBe(201);
    expect(first.body.orderStatus).toBe("APROBADA");

    const second = await request(app.getHttpServer()).post(`/orders/${orderB.accessToken}/payment`).send({ txHash: sharedHash });
    expect(second.status).toBe(201);
    expect(second.body.orderStatus).toBe("RECHAZADA");
    expect(second.body.reason).toBe("hash-duplicado");
  });

  it("cola de revisión y override manual: REQUIERE_REVISION -> RECHAZADA con nota", async () => {
    const { order } = await createCampaignEventOrder();
    await prisma.order.update({ where: { id: order.id }, data: { status: "REQUIERE_REVISION" } });

    const queueRes = await request(app.getHttpServer())
      .get("/payments/review-queue")
      .set("Authorization", `Bearer ${superAdminToken}`);
    expect(queueRes.status).toBe(200);
    expect(queueRes.body.requiresReview.some((r: { orderId: string }) => r.orderId === order.id)).toBe(true);

    const reviewRes = await request(app.getHttpServer())
      .patch(`/orders/${order.id}/payment-review`)
      .set("Authorization", `Bearer ${operatorToken}`)
      .send({ decision: "RECHAZADA", note: "comprobante ilegible" });
    expect(reviewRes.status).toBe(200);

    const updated = await prisma.order.findUniqueOrThrow({ where: { id: order.id } });
    expect(updated.status).toBe("RECHAZADA");
    expect(updated.staffReviewNote).toBe("comprobante ilegible");
  });

  it("cola de devoluciones: lista las órdenes EXCLUIDA_DEVOLUCION para admin y operador, y exige sesión", async () => {
    const { order } = await createCampaignEventOrder();
    await prisma.order.update({
      where: { id: order.id },
      data: { status: "EXCLUIDA_DEVOLUCION", paymentTxHash: "0x" + "d".repeat(64) },
    });

    const noToken = await request(app.getHttpServer()).get("/payments/refund-queue");
    expect(noToken.status).toBe(401);

    for (const token of [superAdminToken, operatorToken]) {
      const res = await request(app.getHttpServer()).get("/payments/refund-queue").set("Authorization", `Bearer ${token}`);
      expect(res.status).toBe(200);
      const row = res.body.find((r: { orderId: string }) => r.orderId === order.id);
      expect(row).toEqual(expect.objectContaining({
        status: "EXCLUIDA_DEVOLUCION", publicName: "Ana", whatsapp: "+1", paymentTxHash: "0x" + "d".repeat(64),
      }));
    }
  });
});
