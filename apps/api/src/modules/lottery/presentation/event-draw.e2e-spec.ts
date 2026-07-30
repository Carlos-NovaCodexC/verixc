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

describe("EventDrawController (e2e)", () => {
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
      data: { email: `super-admin-draw-e2e-${Date.now()}@verixc.local`, passwordHash: "irrelevante", role: "SUPER_ADMIN" },
    });
    superAdminUserId = superAdminUser.id;
    superAdminToken = accessTokenService.sign({ sub: superAdminUserId, role: Role.SUPER_ADMIN });
    operatorToken = accessTokenService.sign({ sub: "operator-1", role: Role.OPERATOR });
  });

  afterAll(async () => {
    const events = await prisma.event.findMany({ where: { campaignId: { in: createdCampaignIds } }, select: { id: true } });
    await prisma.order.deleteMany({ where: { eventId: { in: events.map((e) => e.id) } } }).catch(() => undefined);
    await prisma.campaign.deleteMany({ where: { id: { in: createdCampaignIds } } }).catch(() => undefined);
    await prisma.stepUpToken.deleteMany({ where: { userId: superAdminUserId } }).catch(() => undefined);
    await prisma.user.delete({ where: { id: superAdminUserId } }).catch(() => undefined);
    await app.close();
  });

  async function createLotteryEvent(overrides: { eventDate?: Date } = {}) {
    const campaign = await prisma.campaign.create({
      data: { name: `Campaña sorteo e2e ${Date.now()}`, description: "desc", currency: "USDT_BEP20", rules: "reglas", status: "ACTIVA" },
    });
    createdCampaignIds.push(campaign.id);
    const event = await prisma.event.create({
      data: {
        campaignId: campaign.id, name: "Evento LOTTERY e2e", prizeDescription: "100 USDT",
        eventDate: overrides.eventDate ?? new Date(Date.now() - 60_000),
        selectionMethod: "LOTTERY", digitCount: 2, maxBuyersPerNumber: 1, numberPrice: 1, status: "ACTIVA",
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

  it("401 sin token, 403 para Operador, en el endpoint manual", async () => {
    const { campaign, event } = await createLotteryEvent();

    const noToken = await request(app.getHttpServer())
      .patch(`/campaigns/${campaign.id}/events/${event.id}/draw/manual`)
      .send({ stepUpToken: "x", winningNumber: "07", lotteryName: "Lotería Nacional", officialUrl: "https://loterianacional.example/resultados" });
    expect(noToken.status).toBe(401);

    const asOperator = await request(app.getHttpServer())
      .patch(`/campaigns/${campaign.id}/events/${event.id}/draw/manual`)
      .set("Authorization", `Bearer ${operatorToken}`)
      .send({ stepUpToken: "x", winningNumber: "07", lotteryName: "Lotería Nacional", officialUrl: "https://loterianacional.example/resultados" });
    expect(asOperator.status).toBe(403);
  });

  it("401 con stepUpToken inválido para SUPER_ADMIN", async () => {
    const { campaign, event } = await createLotteryEvent();

    const res = await request(app.getHttpServer())
      .patch(`/campaigns/${campaign.id}/events/${event.id}/draw/manual`)
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({ stepUpToken: "token-invalido", winningNumber: "07", lotteryName: "Lotería Nacional", officialUrl: "https://loterianacional.example/resultados" });

    expect(res.status).toBe(401);
  });

  it("400 si winningNumber no tiene exactamente digitCount dígitos", async () => {
    const { campaign, event } = await createLotteryEvent();
    const stepUpToken = await issueStepUpToken();

    const res = await request(app.getHttpServer())
      .patch(`/campaigns/${campaign.id}/events/${event.id}/draw/manual`)
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({ stepUpToken, winningNumber: "7", lotteryName: "Lotería Nacional", officialUrl: "https://loterianacional.example/resultados" });

    expect(res.status).toBe(400);
  });

  it("409 si todavía no llega eventDate", async () => {
    const { campaign, event } = await createLotteryEvent({ eventDate: new Date(Date.now() + 60 * 60_000) });
    const stepUpToken = await issueStepUpToken();

    const res = await request(app.getHttpServer())
      .patch(`/campaigns/${campaign.id}/events/${event.id}/draw/manual`)
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({ stepUpToken, winningNumber: "07", lotteryName: "Lotería Nacional", officialUrl: "https://loterianacional.example/resultados" });

    expect(res.status).toBe(409);
  });

  it("flujo real completo: registra el resultado con step-up válido, GET refleja COMPLETADO, un segundo intento da 409, Event pasa a FINALIZADA", async () => {
    const { campaign, event } = await createLotteryEvent();

    const beforeGet = await request(app.getHttpServer())
      .get(`/campaigns/${campaign.id}/events/${event.id}/draw`)
      .set("Authorization", `Bearer ${superAdminToken}`);
    expect(beforeGet.status).toBe(200);
    // NestJS trata un valor de retorno `null`/`undefined` del controller
    // como "sin contenido": el body real es una cadena vacía
    // (content-length: 0, sin content-type), no el literal JSON "null" —
    // confirmado con un diagnóstico real contra el servidor, no supuesto.
    // apiFetch (frontend) ya normaliza esto a `undefined` desde el fix
    // previo de Módulo 5 (PaymentsReviewScreen), así que ningún consumidor
    // aguas abajo distingue esto de un `null` explícito.
    expect(beforeGet.text).toBe("");

    const stepUpToken = await issueStepUpToken();
    const recordRes = await request(app.getHttpServer())
      .patch(`/campaigns/${campaign.id}/events/${event.id}/draw/manual`)
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({ stepUpToken, winningNumber: "07", lotteryName: "Lotería Nacional", officialUrl: "https://loterianacional.example/resultados" });
    expect(recordRes.status).toBe(200);
    expect(recordRes.body).toEqual({ winnersCount: 0 });

    const afterGet = await request(app.getHttpServer())
      .get(`/campaigns/${campaign.id}/events/${event.id}/draw`)
      .set("Authorization", `Bearer ${operatorToken}`);
    expect(afterGet.status).toBe(200);
    expect(afterGet.body.status).toBe("COMPLETADO");
    expect(afterGet.body.winningNumber).toBe("07");

    const secondStepUpToken = await issueStepUpToken();
    const secondAttempt = await request(app.getHttpServer())
      .patch(`/campaigns/${campaign.id}/events/${event.id}/draw/manual`)
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({ stepUpToken: secondStepUpToken, winningNumber: "08", lotteryName: "Otra Lotería", officialUrl: "https://otra.example/r" });
    expect(secondAttempt.status).toBe(409);

    const eventAfter = await prisma.event.findUnique({ where: { id: event.id } });
    expect(eventAfter!.status).toBe("FINALIZADA");
  });
});
