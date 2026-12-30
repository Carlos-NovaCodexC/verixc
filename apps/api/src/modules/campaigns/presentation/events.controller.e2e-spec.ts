import { Test } from "@nestjs/testing";
import { INestApplication, ValidationPipe } from "@nestjs/common";
import request from "supertest";
import { Role } from "@verixc/shared";
import { AppModule } from "../../../app.module";
import { AccessTokenService } from "../../auth/infrastructure/access-token.service";
import { PrismaService } from "../../../core/prisma/prisma.service";

describe("EventsController (e2e)", () => {
  let app: INestApplication;
  let accessTokenService: AccessTokenService;
  let prisma: PrismaService;
  let superAdminToken: string;
  let operatorToken: string;
  const createdCampaignIds: string[] = [];

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    await app.init();
    accessTokenService = moduleRef.get(AccessTokenService);
    prisma = moduleRef.get(PrismaService);
    superAdminToken = accessTokenService.sign({ sub: "super-admin-1", role: Role.SUPER_ADMIN });
    operatorToken = accessTokenService.sign({ sub: "operator-1", role: Role.OPERATOR });
  });

  afterAll(async () => {
    await prisma.campaign.deleteMany({ where: { id: { in: createdCampaignIds } } });
    await app.close();
  });

  async function createCampaign() {
    const campaign = await prisma.campaign.create({
      data: { name: `Campaña eventos e2e ${Date.now()}`, description: "desc", currency: "USDT_BEP20", rules: "reglas" },
    });
    createdCampaignIds.push(campaign.id);
    return campaign;
  }

  const validEventBody = {
    name: "Evento 1",
    prizeDescription: "100 USDT",
    eventDate: "2026-12-01T20:00:00.000Z",
    selectionMethod: "BLOCKCHAIN",
    digitCount: 3,
    maxBuyersPerNumber: 5,
    numberPrice: 2,
    prizeAmount: "100",
    prizeCurrency: "USDT_BEP20",
    salesCutoffMinutes: 120,
  };

  it("rechaza sin token (401) y a un Operador (403)", async () => {
    const campaign = await createCampaign();
    const noToken = await request(app.getHttpServer()).get(`/campaigns/${campaign.id}/events`);
    expect(noToken.status).toBe(401);

    const asOperator = await request(app.getHttpServer())
      .get(`/campaigns/${campaign.id}/events`)
      .set("Authorization", `Bearer ${operatorToken}`);
    expect(asOperator.status).toBe(403);
  });

  it("crea, lista, obtiene, y actualiza un evento dentro de una campaña", async () => {
    const campaign = await createCampaign();

    const createRes = await request(app.getHttpServer())
      .post(`/campaigns/${campaign.id}/events`)
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send(validEventBody);
    expect(createRes.status).toBe(201);
    expect(createRes.body.status).toBe("BORRADOR");
    expect(createRes.body.drawRuleVersion).toBe(2);
    expect(createRes.body.prizeAmount).toBe("100");
    expect(createRes.body.prizeCurrency).toBe("USDT_BEP20");
    const eventId = createRes.body.id;

    const listRes = await request(app.getHttpServer())
      .get(`/campaigns/${campaign.id}/events`)
      .set("Authorization", `Bearer ${superAdminToken}`);
    expect(listRes.status).toBe(200);
    expect(listRes.body.some((e: { id: string }) => e.id === eventId)).toBe(true);

    const updateRes = await request(app.getHttpServer())
      .patch(`/campaigns/${campaign.id}/events/${eventId}`)
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({ ...validEventBody, name: "Evento actualizado" });
    expect(updateRes.status).toBe(200);
    expect(updateRes.body.name).toBe("Evento actualizado");
  });

  it.each(["0", "-5", "abc", "1.1234567", ""])("rechaza prizeAmount inválido %p (400)", async (prizeAmount) => {
    const campaign = await createCampaign();
    const res = await request(app.getHttpServer())
      .post(`/campaigns/${campaign.id}/events`)
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({ ...validEventBody, prizeAmount });
    expect(res.status).toBe(400);
  });

  it("tras la primera orden aprobada bloquea cambios críticos (409) pero permite el nombre", async () => {
    const campaign = await createCampaign();
    const createRes = await request(app.getHttpServer())
      .post(`/campaigns/${campaign.id}/events`)
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send(validEventBody);
    const eventId = createRes.body.id;
    const url = `/campaigns/${campaign.id}/events/${eventId}`;

    // Sin órdenes aprobadas todavía, el precio se puede cambiar.
    const before = await request(app.getHttpServer()).patch(url).set("Authorization", `Bearer ${superAdminToken}`)
      .send({ ...validEventBody, numberPrice: 3 });
    expect(before.status).toBe(200);

    await prisma.order.create({
      data: {
        eventId, publicName: "Ana", whatsapp: "+50688887777", quantity: 1, unitPrice: 3, totalValue: 3,
        currency: "USDT_BEP20", status: "APROBADA", expiresAt: new Date(Date.now() + 60_000),
        numbers: { create: [{ eventId, number: 1 }] },
      },
    });

    const blocked = await request(app.getHttpServer()).patch(url).set("Authorization", `Bearer ${superAdminToken}`)
      .send({ ...validEventBody, numberPrice: 1 });
    expect(blocked.status).toBe(409);
    const blockedDate = await request(app.getHttpServer()).patch(url).set("Authorization", `Bearer ${superAdminToken}`)
      .send({ ...validEventBody, numberPrice: 3, eventDate: "2030-01-01T00:00:00.000Z" });
    expect(blockedDate.status).toBe(409);

    const allowed = await request(app.getHttpServer()).patch(url).set("Authorization", `Bearer ${superAdminToken}`)
      .send({ ...validEventBody, numberPrice: 3, eventDate: validEventBody.eventDate, name: "Solo cambia el nombre" });
    expect(allowed.status).toBe(200);
    expect(allowed.body.numberPrice).toBe(3);
    expect(allowed.body.name).toBe("Solo cambia el nombre");

    await prisma.order.deleteMany({ where: { eventId } });
  });

  it("rechaza digitCount inválido (400)", async () => {
    const campaign = await createCampaign();
    const res = await request(app.getHttpServer())
      .post(`/campaigns/${campaign.id}/events`)
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({ ...validEventBody, digitCount: 5 });
    expect(res.status).toBe(400);
  });

  it("rechaza activar un evento si la campaña padre no está ACTIVA (409)", async () => {
    const campaign = await createCampaign();
    const createRes = await request(app.getHttpServer())
      .post(`/campaigns/${campaign.id}/events`)
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send(validEventBody);
    const eventId = createRes.body.id;

    const activateRes = await request(app.getHttpServer())
      .patch(`/campaigns/${campaign.id}/events/${eventId}/status`)
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({ status: "ACTIVA" });
    expect(activateRes.status).toBe(409);
  });

  it("permite activar un evento cuando la campaña padre ya está ACTIVA", async () => {
    const campaign = await createCampaign();
    await request(app.getHttpServer())
      .patch(`/campaigns/${campaign.id}/status`)
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({ status: "ACTIVA" });

    const createRes = await request(app.getHttpServer())
      .post(`/campaigns/${campaign.id}/events`)
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send(validEventBody);
    const eventId = createRes.body.id;
    // La wallet receptora solo es escribible por el endpoint dedicado con
    // step-up de Módulo 4 (Tarea 9, todavía no implementada en este punto
    // del plan) — se setea directo en la DB, ajeno a lo que este test
    // verifica (la transición de estado depende de la campaña ACTIVA).
    await prisma.event.update({ where: { id: eventId }, data: { receivingWalletAddress: "0xWallet0000000000000000000000000000000" } });

    const activateRes = await request(app.getHttpServer())
      .patch(`/campaigns/${campaign.id}/events/${eventId}/status`)
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({ status: "ACTIVA" });
    expect(activateRes.status).toBe(200);
    expect(activateRes.body.status).toBe("ACTIVA");
  });

  it("elimina un evento BORRADOR (200) y rechaza eliminar uno ACTIVA (409)", async () => {
    const campaign = await createCampaign();
    const createRes = await request(app.getHttpServer())
      .post(`/campaigns/${campaign.id}/events`)
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send(validEventBody);
    const eventId = createRes.body.id;

    const deleteRes = await request(app.getHttpServer())
      .delete(`/campaigns/${campaign.id}/events/${eventId}`)
      .set("Authorization", `Bearer ${superAdminToken}`);
    expect(deleteRes.status).toBe(200);

    await request(app.getHttpServer())
      .patch(`/campaigns/${campaign.id}/status`)
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({ status: "ACTIVA" });
    const secondEventRes = await request(app.getHttpServer())
      .post(`/campaigns/${campaign.id}/events`)
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send(validEventBody);
    await prisma.event.update({
      where: { id: secondEventRes.body.id },
      data: { receivingWalletAddress: "0xWallet0000000000000000000000000000000" },
    });
    await request(app.getHttpServer())
      .patch(`/campaigns/${campaign.id}/events/${secondEventRes.body.id}/status`)
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({ status: "ACTIVA" });

    const rejectedDeleteRes = await request(app.getHttpServer())
      .delete(`/campaigns/${campaign.id}/events/${secondEventRes.body.id}`)
      .set("Authorization", `Bearer ${superAdminToken}`);
    expect(rejectedDeleteRes.status).toBe(409);
  });

  // Hallazgo real (verificación en vivo de PaymentsReviewScreen, Módulo 4):
  // un evento BORRADOR con órdenes asociadas (posible solo con datos
  // residuales de e2e, ya que reserve-order.use-case.ts exige evento ACTIVA
  // y ACTIVA nunca vuelve a BORRADOR — pero un bug futuro o una orden
  // huérfana podría dejar este mismo estado) tiraba un 500 real
  // ("Foreign key constraint violated: Order_eventId_fkey") en vez de un
  // error claro, porque DeleteEventUseCase no verificaba órdenes antes de
  // llamar a prisma.event.delete().
  it("rechaza eliminar un evento BORRADOR con órdenes asociadas (409, no 500)", async () => {
    const campaign = await createCampaign();
    const createRes = await request(app.getHttpServer())
      .post(`/campaigns/${campaign.id}/events`)
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send(validEventBody);
    const eventId = createRes.body.id;

    const order = await prisma.order.create({
      data: {
        eventId,
        publicName: "Orden huérfana de prueba",
        whatsapp: "+50688887777",
        quantity: 1,
        unitPrice: 2,
        totalValue: 2,
        currency: "USDT_BEP20",
        expiresAt: new Date(Date.now() + 15 * 60_000),
      },
    });

    try {
      const deleteRes = await request(app.getHttpServer())
        .delete(`/campaigns/${campaign.id}/events/${eventId}`)
        .set("Authorization", `Bearer ${superAdminToken}`);
      expect(deleteRes.status).toBe(409);
      expect(deleteRes.body.message).toMatch(/órdenes asociadas/);

      const eventStillExists = await prisma.event.findUnique({ where: { id: eventId } });
      expect(eventStillExists).not.toBeNull();
    } finally {
      // Limpieza explícita: el afterAll de este archivo borra Campaign
      // directo (Campaign -> Event es CASCADE), pero Order -> Event es
      // Restrict — dejar esta orden sin borrar aquí filtraría el mismo bug
      // de FK a la limpieza del test, como ya documentado en este proyecto.
      await prisma.order.delete({ where: { id: order.id } });
    }
  });
});
