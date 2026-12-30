import { Test } from "@nestjs/testing";
import { INestApplication, ValidationPipe } from "@nestjs/common";
import request from "supertest";
import { Role } from "@verixc/shared";
import { AppModule } from "../../../app.module";
import { AccessTokenService } from "../../auth/infrastructure/access-token.service";
import { PrismaService } from "../../../core/prisma/prisma.service";
import { deleteCampaignCascade } from "../../../test-support/cleanup";

const DAY = 86_400_000;

describe("PostponementController (e2e)", () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let superAdminToken: string;
  let operatorToken: string;
  const campaignIds: string[] = [];

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    await app.init();
    prisma = moduleRef.get(PrismaService);
    const tokens = moduleRef.get(AccessTokenService);
    superAdminToken = tokens.sign({ sub: "super-admin-1", role: Role.SUPER_ADMIN });
    operatorToken = tokens.sign({ sub: "operator-1", role: Role.OPERATOR });
  });
  afterAll(async () => {
    for (const id of campaignIds) await deleteCampaignCascade(prisma, id);
    await app.close();
  });

  async function createEvent() {
    const campaign = await prisma.campaign.create({ data: { name: `Camp pospone ${Date.now()}`, description: "d", currency: "USDT_BEP20", rules: "r", status: "ACTIVA" } });
    campaignIds.push(campaign.id);
    const event = await prisma.event.create({
      data: {
        campaignId: campaign.id, name: "E", prizeDescription: "p", eventDate: new Date(Date.now() + 10 * DAY), selectionMethod: "BLOCKCHAIN",
        digitCount: 3, maxBuyersPerNumber: 1, numberPrice: 2, status: "ACTIVA", drawRuleVersion: 2, salesCutoffMinutes: 120,
        receivingWalletAddress: "0x" + "2".repeat(40),
      },
    });
    return { campaign, event };
  }
  const body = (event: { eventDate: Date }) => ({ newDate: new Date(event.eventDate.getTime() + 7 * DAY).toISOString(), reason: "No se vendieron todos los números" });

  it("solo el Super Admin puede posponer: sin token 401, Operador 403", async () => {
    const { campaign, event } = await createEvent();
    const url = `/campaigns/${campaign.id}/events/${event.id}/postpone`;
    expect((await request(app.getHttpServer()).post(url).send(body(event))).status).toBe(401);
    expect((await request(app.getHttpServer()).post(url).set("Authorization", `Bearer ${operatorToken}`).send(body(event))).status).toBe(403);
  });

  it("pospone, queda público y en la auditoría interna; exige motivo y solo hacia adelante", async () => {
    const { campaign, event } = await createEvent();
    const url = `/campaigns/${campaign.id}/events/${event.id}/postpone`;
    const auth = { Authorization: `Bearer ${superAdminToken}` };

    expect((await request(app.getHttpServer()).post(url).set(auth).send({ ...body(event), reason: "" })).status).toBe(400);
    expect((await request(app.getHttpServer()).post(url).set(auth).send({ newDate: new Date(event.eventDate.getTime() - DAY).toISOString(), reason: "Intento de adelantar" })).status).toBe(400);

    const ok = await request(app.getHttpServer()).post(url).set(auth).send(body(event));
    expect(ok.status).toBe(201);

    const publicList = await request(app.getHttpServer()).get(`/public/events/${event.id}/postponements`);
    expect(publicList.status).toBe(200);
    expect(publicList.body).toHaveLength(1);
    expect(publicList.body[0]).toMatchObject({ reason: "No se vendieron todos los números" });
    expect(JSON.stringify(publicList.body)).not.toContain("super-admin-1");

    const audit = await prisma.auditLog.findMany({ where: { action: "EVENT_POSTPONED", entityId: event.id } });
    expect(audit).toHaveLength(1);

    const asOperator = await request(app.getHttpServer()).get(`/events/${event.id}/postponements`).set("Authorization", `Bearer ${operatorToken}`);
    expect(asOperator.status).toBe(200);
  });

  it("devolución voluntaria: pública con el enlace de la orden, solo tras un aplazamiento", async () => {
    const { campaign, event } = await createEvent();
    const order = await prisma.order.create({
      data: {
        eventId: event.id, publicName: "X", whatsapp: "+57 300", quantity: 1, unitPrice: 2, totalValue: 2, currency: "USDT_BEP20",
        status: "APROBADA", expiresAt: new Date(), approvedAt: new Date(), numbers: { create: [{ number: 5, eventId: event.id }] },
      },
    });
    const refundUrl = `/public/orders/${order.accessToken}/request-refund`;
    expect((await request(app.getHttpServer()).post(refundUrl)).status).toBe(409);

    await request(app.getHttpServer()).post(`/campaigns/${campaign.id}/events/${event.id}/postpone`).set("Authorization", `Bearer ${superAdminToken}`).send(body(event));
    expect((await request(app.getHttpServer()).post(refundUrl)).status).toBe(200);
    expect((await prisma.order.findUniqueOrThrow({ where: { id: order.id } })).status).toBe("EXCLUIDA_DEVOLUCION");
    expect((await request(app.getHttpServer()).post("/public/orders/no-existe/request-refund")).status).toBe(404);
  });
});
