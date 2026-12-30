import { randomBytes } from "crypto";
import Decimal from "decimal.js";
import { BscRpcClient } from "../../payments/infrastructure/bsc-rpc.client";
import { Test } from "@nestjs/testing";
import { INestApplication, ValidationPipe } from "@nestjs/common";
import request from "supertest";
import { Role } from "@verixc/shared";
import { AppModule } from "../../../app.module";
import { AccessTokenService } from "../../auth/infrastructure/access-token.service";
import { PrismaService } from "../../../core/prisma/prisma.service";
import { hashOpaqueToken } from "../../../shared/security/hash-opaque-token";
import { STEP_UP_TOKEN_REPOSITORY, StepUpTokenRepository } from "../../auth/domain/step-up-token.repository";

const TEST_TOKEN = "0x55d398326f99059fF775485246999027B3197955";
const bscRpcMock = { getConfirmedTransfer: jest.fn() };
const confirmedFor = (to: string, amount: string) => ({ kind: "confirmed" as const, blockNumber: 1234n, to, tokenContract: TEST_TOKEN, amount: new Decimal(amount) });
const VALID_HASH = "0x" + "a".repeat(64);
const VALID_HASH_2 = "0x" + "b".repeat(64);

describe("EventDrawWinnersController (e2e)", () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let accessTokenService: AccessTokenService;
  let stepUpTokenRepository: StepUpTokenRepository;
  let superAdminToken: string;
  let superAdminUserId: string;
  const createdCampaignIds: string[] = [];

  beforeAll(async () => {
    process.env.BSC_NETWORK = "testnet";
    process.env.BSC_USDT_CONTRACT_ADDRESS_TESTNET = TEST_TOKEN;
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(BscRpcClient).useValue(bscRpcMock)
      .compile();
    app = moduleRef.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    await app.init();

    accessTokenService = moduleRef.get(AccessTokenService);
    prisma = moduleRef.get(PrismaService);
    stepUpTokenRepository = moduleRef.get(STEP_UP_TOKEN_REPOSITORY);

    const superAdminUser = await prisma.user.create({
      data: { email: `super-admin-winners-e2e-${Date.now()}@verixc.local`, passwordHash: "irrelevante", role: "SUPER_ADMIN" },
    });
    superAdminUserId = superAdminUser.id;
    superAdminToken = accessTokenService.sign({ sub: superAdminUserId, role: Role.SUPER_ADMIN });
  });

  afterAll(async () => {
    const events = await prisma.event.findMany({ where: { campaignId: { in: createdCampaignIds } }, select: { id: true } });
    const draws = await prisma.eventDraw.findMany({ where: { eventId: { in: events.map((e) => e.id) } }, select: { id: true } });
    // `EventDrawWinner.orderId -> Order.id` y `Order.eventId -> Event.id` son RESTRICT (no cascade), así
    // que hay que borrar EventDrawWinner (que cascadea PrizeDelivery) antes que Order, y Order antes que
    // Event/Campaign — el orden inverso deja huérfano el árbol completo en la base de dev silenciosamente.
    await prisma.eventDrawWinner.deleteMany({ where: { eventDrawId: { in: draws.map((d) => d.id) } } }).catch(() => undefined);
    await prisma.order.deleteMany({ where: { eventId: { in: events.map((e) => e.id) } } }).catch(() => undefined);
    await prisma.campaign.deleteMany({ where: { id: { in: createdCampaignIds } } }).catch(() => undefined);
    await prisma.stepUpToken.deleteMany({ where: { userId: superAdminUserId } }).catch(() => undefined);
    await prisma.user.delete({ where: { id: superAdminUserId } }).catch(() => undefined);
    await app.close();
  });

  async function createEventWithWinner() {
    const campaign = await prisma.campaign.create({
      data: { name: `Campaña ganadores e2e ${Date.now()}`, description: "desc", currency: "USDT_BEP20", rules: "reglas", status: "ACTIVA" },
    });
    createdCampaignIds.push(campaign.id);
    const event = await prisma.event.create({
      data: {
        campaignId: campaign.id, name: "Evento ganador e2e", prizeDescription: "100 USDT",
        eventDate: new Date(Date.now() - 60_000), selectionMethod: "LOTTERY", digitCount: 2,
        maxBuyersPerNumber: 1, numberPrice: 1, status: "FINALIZADA", prizeAmount: "100", prizeCurrency: "USDT_BEP20",
      },
    });
    const order = await prisma.order.create({
      data: {
        eventId: event.id, publicName: "Ana Pérez", whatsapp: "+50688887777", quantity: 1, unitPrice: 1, totalValue: 1,
        currency: "USDT_BEP20", status: "APROBADA", expiresAt: new Date(Date.now() + 15 * 60_000),
        numbers: { create: [{ eventId: event.id, number: 7 }] },
      },
    });
    const draw = await prisma.eventDraw.create({ data: { eventId: event.id, method: "LOTTERY", status: "COMPLETADO", winningNumber: "07" } });
    const winner = await prisma.eventDrawWinner.create({ data: { eventDrawId: draw.id, orderId: order.id } });
    return { campaign, event, winner };
  }

  async function issueStepUpToken() {
    const plainStepUpToken = randomBytes(32).toString("base64url");
    await stepUpTokenRepository.create({
      userId: superAdminUserId, tokenHash: hashOpaqueToken(plainStepUpToken), expiresAt: new Date(Date.now() + 60_000),
    });
    return plainStepUpToken;
  }

  it("GET .../draw/winners devuelve el contacto completo del ganador", async () => {
    const { campaign, event } = await createEventWithWinner();

    const res = await request(app.getHttpServer())
      .get(`/campaigns/${campaign.id}/events/${event.id}/draw/winners`)
      .set("Authorization", `Bearer ${superAdminToken}`);

    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(1);
    expect(res.body[0]).toEqual(expect.objectContaining({ publicName: "Ana Pérez", whatsapp: "+50688887777", numbers: [7], delivery: null }));
  });

  it("401 sin token en POST .../delivery", async () => {
    const { campaign, event, winner } = await createEventWithWinner();

    const res = await request(app.getHttpServer())
      .post(`/campaigns/${campaign.id}/events/${event.id}/draw/winners/${winner.id}/delivery`)
      .send({ stepUpToken: "x", destinationWallet: "0x1111111111111111111111111111111111111111", deliveryTxHash: VALID_HASH, deliveredAt: new Date().toISOString() });

    expect(res.status).toBe(401);
  });

  it("401 con stepUpToken inválido para SUPER_ADMIN (JWT válido no basta)", async () => {
    const { campaign, event, winner } = await createEventWithWinner();

    const res = await request(app.getHttpServer())
      .post(`/campaigns/${campaign.id}/events/${event.id}/draw/winners/${winner.id}/delivery`)
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({ stepUpToken: "token-invalido", destinationWallet: "0x1111111111111111111111111111111111111111", deliveryTxHash: VALID_HASH, deliveredAt: new Date().toISOString() });

    expect(res.status).toBe(401);
  });

  it("404 si el eventDrawWinnerId no existe", async () => {
    const { campaign, event } = await createEventWithWinner();
    const stepUpToken = await issueStepUpToken();

    const res = await request(app.getHttpServer())
      .post(`/campaigns/${campaign.id}/events/${event.id}/draw/winners/00000000-0000-0000-0000-000000000000/delivery`)
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({ stepUpToken, destinationWallet: "0x1111111111111111111111111111111111111111", deliveryTxHash: VALID_HASH, deliveredAt: new Date().toISOString() });

    expect(res.status).toBe(404);
  });

  it("404 si el eventDrawWinnerId pertenece a OTRO evento", async () => {
    const { winner: winnerA } = await createEventWithWinner();
    const { campaign: campaignB, event: eventB } = await createEventWithWinner();
    const stepUpToken = await issueStepUpToken();

    const res = await request(app.getHttpServer())
      .post(`/campaigns/${campaignB.id}/events/${eventB.id}/draw/winners/${winnerA.id}/delivery`)
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({ stepUpToken, destinationWallet: "0x1111111111111111111111111111111111111111", deliveryTxHash: VALID_HASH, deliveredAt: new Date().toISOString() });

    expect(res.status).toBe(404);
  });

  it("400 si destinationWallet no es una dirección válida", async () => {
    const { campaign, event, winner } = await createEventWithWinner();
    const stepUpToken = await issueStepUpToken();

    const res = await request(app.getHttpServer())
      .post(`/campaigns/${campaign.id}/events/${event.id}/draw/winners/${winner.id}/delivery`)
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({ stepUpToken, destinationWallet: "no-es-una-wallet", deliveryTxHash: VALID_HASH, deliveredAt: new Date().toISOString() });

    expect(res.status).toBe(400);
  });

  it("flujo real: registra la entrega con step-up válido, audita PRIZE_DELIVERY_REGISTERED con metadata completa, y un segundo intento da 409", async () => {
    const { campaign, event, winner } = await createEventWithWinner();
    bscRpcMock.getConfirmedTransfer.mockResolvedValue(confirmedFor("0x1111111111111111111111111111111111111111", "100"));
    const stepUpToken = await issueStepUpToken();

    const res = await request(app.getHttpServer())
      .post(`/campaigns/${campaign.id}/events/${event.id}/draw/winners/${winner.id}/delivery`)
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({
        stepUpToken, destinationWallet: "0x1111111111111111111111111111111111111111",
        deliveryTxHash: VALID_HASH_2, deliveredAt: new Date().toISOString(),
      });
    expect(res.status).toBe(201);

    const auditEntry = await prisma.auditLog.findFirst({
      where: { action: "PRIZE_DELIVERY_REGISTERED", entityId: event.id },
      orderBy: { createdAt: "desc" },
    });
    expect(auditEntry).not.toBeNull();
    expect(auditEntry!.actorUserId).toBe(superAdminUserId);
    expect(auditEntry!.metadata).toEqual(expect.objectContaining({
      eventDrawWinnerId: winner.id, orderId: (await prisma.eventDrawWinner.findUniqueOrThrow({ where: { id: winner.id } })).orderId,
      destinationWallet: "0x1111111111111111111111111111111111111111", deliveryTxHash: VALID_HASH_2,
    }));

    const secondStepUpToken = await issueStepUpToken();
    const secondRes = await request(app.getHttpServer())
      .post(`/campaigns/${campaign.id}/events/${event.id}/draw/winners/${winner.id}/delivery`)
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({
        stepUpToken: secondStepUpToken, destinationWallet: "0x2222222222222222222222222222222222222222",
        deliveryTxHash: "0x" + "c".repeat(64), deliveredAt: new Date().toISOString(),
      });
    expect(secondRes.status).toBe(409);

    const listRes = await request(app.getHttpServer())
      .get(`/campaigns/${campaign.id}/events/${event.id}/draw/winners`)
      .set("Authorization", `Bearer ${superAdminToken}`);
    expect(listRes.body[0].delivery).toEqual(expect.objectContaining({ destinationWallet: "0x1111111111111111111111111111111111111111", deliveryTxHash: VALID_HASH_2 }));
  });

  it("monto menor al premio: 422, no se registra nada y queda auditado el intento", async () => {
    const { campaign, event, winner } = await createEventWithWinner();
    bscRpcMock.getConfirmedTransfer.mockResolvedValue(confirmedFor("0x1111111111111111111111111111111111111111", "99"));
    const res = await request(app.getHttpServer())
      .post(`/campaigns/${campaign.id}/events/${event.id}/draw/winners/${winner.id}/delivery`)
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({
        stepUpToken: await issueStepUpToken(), destinationWallet: "0x1111111111111111111111111111111111111111",
        deliveryTxHash: "0x" + "d".repeat(64), deliveredAt: new Date().toISOString(),
      });
    expect(res.status).toBe(422);
    expect(await prisma.prizeDelivery.count({ where: { eventDrawWinnerId: winner.id } })).toBe(0);
    expect(await prisma.auditLog.count({ where: { action: "PRIZE_DELIVERY_VERIFICATION_FAILED", entityId: event.id } })).toBe(1);
  });

  it("entrega verificada: guarda la evidencia on-chain y la auditoría pública la muestra como verificada", async () => {
    const { campaign, event, winner } = await createEventWithWinner();
    bscRpcMock.getConfirmedTransfer.mockResolvedValue(confirmedFor("0x1111111111111111111111111111111111111111", "120"));
    const res = await request(app.getHttpServer())
      .post(`/campaigns/${campaign.id}/events/${event.id}/draw/winners/${winner.id}/delivery`)
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({
        stepUpToken: await issueStepUpToken(), destinationWallet: "0x1111111111111111111111111111111111111111",
        deliveryTxHash: "0x" + "e".repeat(64), deliveredAt: new Date().toISOString(),
      });
    expect(res.status).toBe(201);
    const row = await prisma.prizeDelivery.findUniqueOrThrow({ where: { eventDrawWinnerId: winner.id } });
    expect(row.verifiedOnChain).toBe(true);
    expect(row.verifiedBlockNumber).toBe(1234n);
    expect(row.verifiedAmount?.toString()).toBe("120");
  });

  it("hash ya usado en otra entrega responde 409", async () => {
    const first = await createEventWithWinner();
    const second = await createEventWithWinner();
    const hash = "0x" + "f".repeat(64);
    bscRpcMock.getConfirmedTransfer.mockResolvedValue(confirmedFor("0x1111111111111111111111111111111111111111", "100"));
    const send = async (c: typeof first) => request(app.getHttpServer())
      .post(`/campaigns/${c.campaign.id}/events/${c.event.id}/draw/winners/${c.winner.id}/delivery`)
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({ stepUpToken: await issueStepUpToken(), destinationWallet: "0x1111111111111111111111111111111111111111", deliveryTxHash: hash, deliveredAt: new Date().toISOString() });
    expect((await send(first)).status).toBe(201);
    const res = await send(second);
    expect(res.status).toBe(409);
    expect(res.body.message).toMatch(/ya se usó/);
  });
});
