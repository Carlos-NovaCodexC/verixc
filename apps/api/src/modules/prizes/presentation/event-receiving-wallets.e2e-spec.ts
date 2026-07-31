import { randomBytes } from "crypto";
import { Test } from "@nestjs/testing";
import { INestApplication, ValidationPipe } from "@nestjs/common";
import request from "supertest";
import { Role } from "@verixc/shared";
import { AppModule } from "../../../app.module";
import { AccessTokenService } from "../../auth/infrastructure/access-token.service";
import { PrismaService } from "../../../core/prisma/prisma.service";
import { hashOpaqueToken } from "../../../shared/security/hash-opaque-token";
import { STEP_UP_TOKEN_REPOSITORY, StepUpTokenRepository } from "../../auth/domain/step-up-token.repository";

describe("EventReceivingWalletsController (e2e)", () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let accessTokenService: AccessTokenService;
  let stepUpTokenRepository: StepUpTokenRepository;
  let superAdminToken: string;
  let superAdminUserId: string;
  let operatorToken: string;
  const createdCampaignIds: string[] = [];

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    await app.init();

    accessTokenService = moduleRef.get(AccessTokenService);
    prisma = moduleRef.get(PrismaService);
    stepUpTokenRepository = moduleRef.get(STEP_UP_TOKEN_REPOSITORY);

    const superAdminUser = await prisma.user.create({
      data: { email: `super-admin-wallets-e2e-${Date.now()}@verixc.local`, passwordHash: "irrelevante", role: "SUPER_ADMIN" },
    });
    superAdminUserId = superAdminUser.id;
    superAdminToken = accessTokenService.sign({ sub: superAdminUserId, role: Role.SUPER_ADMIN });
    operatorToken = accessTokenService.sign({ sub: "operator-1", role: Role.OPERATOR });
  });

  afterAll(async () => {
    const events = await prisma.event.findMany({ where: { campaignId: { in: createdCampaignIds } }, select: { id: true } });
    await prisma.eventReceivingWallet.deleteMany({ where: { eventId: { in: events.map((e) => e.id) } } }).catch(() => undefined);
    await prisma.campaign.deleteMany({ where: { id: { in: createdCampaignIds } } }).catch(() => undefined);
    await prisma.stepUpToken.deleteMany({ where: { userId: superAdminUserId } }).catch(() => undefined);
    await prisma.user.delete({ where: { id: superAdminUserId } }).catch(() => undefined);
    await app.close();
  });

  async function createEvent() {
    const campaign = await prisma.campaign.create({
      data: { name: `Campaña wallets e2e ${Date.now()}`, description: "desc", currency: "USDT_BEP20", rules: "reglas", status: "ACTIVA" },
    });
    createdCampaignIds.push(campaign.id);
    const event = await prisma.event.create({
      data: {
        campaignId: campaign.id, name: "Evento wallets e2e", prizeDescription: "100 USDT",
        eventDate: new Date(Date.now() + 24 * 60 * 60_000),
        selectionMethod: "BLOCKCHAIN", digitCount: 2, maxBuyersPerNumber: 1, numberPrice: 1, status: "BORRADOR",
      },
    });
    return { campaign, event };
  }

  async function issueStepUpToken() {
    const plainStepUpToken = randomBytes(32).toString("base64url");
    await stepUpTokenRepository.create({
      userId: superAdminUserId, tokenHash: hashOpaqueToken(plainStepUpToken), expiresAt: new Date(Date.now() + 60_000),
    });
    return plainStepUpToken;
  }

  it("401 sin token, 403 para Operador, en POST .../receiving-wallets", async () => {
    const { campaign, event } = await createEvent();

    const noToken = await request(app.getHttpServer())
      .post(`/campaigns/${campaign.id}/events/${event.id}/receiving-wallets`)
      .send({ stepUpToken: "x", address: "0x1111111111111111111111111111111111111111" });
    expect(noToken.status).toBe(401);

    const asOperator = await request(app.getHttpServer())
      .post(`/campaigns/${campaign.id}/events/${event.id}/receiving-wallets`)
      .set("Authorization", `Bearer ${operatorToken}`)
      .send({ stepUpToken: "x", address: "0x1111111111111111111111111111111111111111" });
    expect(asOperator.status).toBe(403);
  });

  it("401 con stepUpToken inválido para SUPER_ADMIN", async () => {
    const { campaign, event } = await createEvent();

    const res = await request(app.getHttpServer())
      .post(`/campaigns/${campaign.id}/events/${event.id}/receiving-wallets`)
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({ stepUpToken: "token-invalido", address: "0x1111111111111111111111111111111111111111" });

    expect(res.status).toBe(401);
  });

  it("flujo real: agrega la wallet con step-up válido, queda activa, y Event.receivingWalletAddress se sincroniza", async () => {
    const { campaign, event } = await createEvent();
    const stepUpToken = await issueStepUpToken();

    const res = await request(app.getHttpServer())
      .post(`/campaigns/${campaign.id}/events/${event.id}/receiving-wallets`)
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({ stepUpToken, address: "0x1111111111111111111111111111111111111111", label: "Principal" });

    expect(res.status).toBe(201);
    expect(res.body.isActive).toBe(true);
    const eventAfter = await prisma.event.findUnique({ where: { id: event.id } });
    expect(eventAfter!.receivingWalletAddress).toBe("0x1111111111111111111111111111111111111111");
  });

  it("flujo real: reactiva una wallet del historial y la marca activa, desactivando la vigente", async () => {
    const { campaign, event } = await createEvent();
    const firstToken = await issueStepUpToken();
    const firstRes = await request(app.getHttpServer())
      .post(`/campaigns/${campaign.id}/events/${event.id}/receiving-wallets`)
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({ stepUpToken: firstToken, address: "0x1111111111111111111111111111111111111111" });
    const firstWalletId = firstRes.body.id;

    const secondToken = await issueStepUpToken();
    await request(app.getHttpServer())
      .post(`/campaigns/${campaign.id}/events/${event.id}/receiving-wallets`)
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({ stepUpToken: secondToken, address: "0x2222222222222222222222222222222222222222" });

    const activateToken = await issueStepUpToken();
    const activateRes = await request(app.getHttpServer())
      .patch(`/campaigns/${campaign.id}/events/${event.id}/receiving-wallets/${firstWalletId}/activate`)
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({ stepUpToken: activateToken });

    expect(activateRes.status).toBe(200);
    expect(activateRes.body.isActive).toBe(true);
    const eventAfter = await prisma.event.findUnique({ where: { id: event.id } });
    expect(eventAfter!.receivingWalletAddress).toBe("0x1111111111111111111111111111111111111111");
  });

  it("GET .../receiving-wallets lista el historial completo (SUPER_ADMIN y OPERATOR)", async () => {
    const { campaign, event } = await createEvent();
    const token1 = await issueStepUpToken();
    await request(app.getHttpServer())
      .post(`/campaigns/${campaign.id}/events/${event.id}/receiving-wallets`)
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({ stepUpToken: token1, address: "0x1111111111111111111111111111111111111111" });
    const token2 = await issueStepUpToken();
    await request(app.getHttpServer())
      .post(`/campaigns/${campaign.id}/events/${event.id}/receiving-wallets`)
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({ stepUpToken: token2, address: "0x2222222222222222222222222222222222222222" });

    const res = await request(app.getHttpServer())
      .get(`/campaigns/${campaign.id}/events/${event.id}/receiving-wallets`)
      .set("Authorization", `Bearer ${operatorToken}`);

    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(2);
  });

  it("PATCH .../receiving-wallets/:id edita el label sin exigir stepUpToken", async () => {
    const { campaign, event } = await createEvent();
    const token = await issueStepUpToken();
    const created = await request(app.getHttpServer())
      .post(`/campaigns/${campaign.id}/events/${event.id}/receiving-wallets`)
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({ stepUpToken: token, address: "0x1111111111111111111111111111111111111111" });

    const res = await request(app.getHttpServer())
      .patch(`/campaigns/${campaign.id}/events/${event.id}/receiving-wallets/${created.body.id}`)
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({ label: "Wallet fría principal" });

    expect(res.status).toBe(200);
    expect(res.body.label).toBe("Wallet fría principal");
  });
});
