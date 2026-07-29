import { join } from "path";
import { Test } from "@nestjs/testing";
import { ValidationPipe } from "@nestjs/common";
import { NestExpressApplication } from "@nestjs/platform-express";
import request from "supertest";
import { Role } from "@verixc/shared";
import { AppModule } from "../../../app.module";
import { AccessTokenService } from "../../auth/infrastructure/access-token.service";
import { PrismaService } from "../../../core/prisma/prisma.service";

const SAMPLE_IMAGE = join(__dirname, "../infrastructure/__fixtures__/sample.png");

describe("CampaignsController (e2e)", () => {
  let app: NestExpressApplication;
  let accessTokenService: AccessTokenService;
  let prisma: PrismaService;
  let superAdminToken: string;
  let operatorToken: string;
  const createdCampaignIds: string[] = [];

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication<NestExpressApplication>();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    // main.ts registra useStaticAssets en bootstrap(), pero este test construye
    // su propia instancia de Nest directamente desde AppModule sin pasar por
    // bootstrap() — hay que replicarlo aquí o /uploads/... nunca se sirve.
    app.useStaticAssets(join(process.cwd(), process.env.UPLOADS_DIR ?? "uploads"), { prefix: "/uploads" });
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
    const res = await request(app.getHttpServer())
      .post("/campaigns")
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({ name: `Campaña e2e ${Date.now()}`, description: "desc", currency: "USDT_BEP20", rules: "reglas" });
    createdCampaignIds.push(res.body.id);
    return res.body as { id: string };
  }

  it("rechaza sin token (401)", async () => {
    const res = await request(app.getHttpServer()).get("/campaigns");
    expect(res.status).toBe(401);
  });

  it("rechaza a un Operador (403)", async () => {
    const res = await request(app.getHttpServer()).get("/campaigns").set("Authorization", `Bearer ${operatorToken}`);
    expect(res.status).toBe(403);
  });

  it("crea, lista con conteo de eventos, obtiene, y actualiza una campaña", async () => {
    const created = await createCampaign();
    expect(created.id).toBeDefined();

    const listRes = await request(app.getHttpServer()).get("/campaigns").set("Authorization", `Bearer ${superAdminToken}`);
    expect(listRes.status).toBe(200);
    const summary = listRes.body.find((c: { id: string }) => c.id === created.id);
    expect(summary.eventCount).toBe(0);

    const getRes = await request(app.getHttpServer())
      .get(`/campaigns/${created.id}`)
      .set("Authorization", `Bearer ${superAdminToken}`);
    expect(getRes.status).toBe(200);
    expect(getRes.body.status).toBe("BORRADOR");

    const updateRes = await request(app.getHttpServer())
      .patch(`/campaigns/${created.id}`)
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({ name: "Nombre actualizado", description: "desc", currency: "USDT_BEP20", rules: "reglas" });
    expect(updateRes.status).toBe(200);
    expect(updateRes.body.name).toBe("Nombre actualizado");
  });

  it("cambia el estado BORRADOR -> ACTIVA y rechaza BORRADOR -> FINALIZADA (409)", async () => {
    const campaign = await createCampaign();

    const activateRes = await request(app.getHttpServer())
      .patch(`/campaigns/${campaign.id}/status`)
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({ status: "ACTIVA" });
    expect(activateRes.status).toBe(200);
    expect(activateRes.body.status).toBe("ACTIVA");

    const secondCampaign = await createCampaign();
    const invalidRes = await request(app.getHttpServer())
      .patch(`/campaigns/${secondCampaign.id}/status`)
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({ status: "FINALIZADA" });
    expect(invalidRes.status).toBe(409);
  });

  it("elimina una campaña BORRADOR y en cascada elimina sus eventos BORRADOR", async () => {
    const campaign = await createCampaign();
    const event = await prisma.event.create({
      data: {
        campaignId: campaign.id,
        name: "Evento para cascada",
        prizeDescription: "100 USDT",
        eventDate: new Date("2026-12-01"),
        selectionMethod: "BLOCKCHAIN",
        digitCount: 3,
        maxBuyersPerNumber: 5,
        numberPrice: 2,
      },
    });

    const deleteRes = await request(app.getHttpServer())
      .delete(`/campaigns/${campaign.id}`)
      .set("Authorization", `Bearer ${superAdminToken}`);
    expect(deleteRes.status).toBe(200);

    expect(await prisma.campaign.findUnique({ where: { id: campaign.id } })).toBeNull();
    expect(await prisma.event.findUnique({ where: { id: event.id } })).toBeNull();
    createdCampaignIds.splice(createdCampaignIds.indexOf(campaign.id), 1);
  });

  it("rechaza eliminar una campaña que no está en BORRADOR (409)", async () => {
    const campaign = await createCampaign();
    await request(app.getHttpServer())
      .patch(`/campaigns/${campaign.id}/status`)
      .set("Authorization", `Bearer ${superAdminToken}`)
      .send({ status: "ACTIVA" });

    const deleteRes = await request(app.getHttpServer())
      .delete(`/campaigns/${campaign.id}`)
      .set("Authorization", `Bearer ${superAdminToken}`);
    expect(deleteRes.status).toBe(409);
  });

  it("sube una imagen real, la campaña queda con imageUrl, y la ruta estática la sirve", async () => {
    const campaign = await createCampaign();

    const uploadRes = await request(app.getHttpServer())
      .post(`/campaigns/${campaign.id}/image`)
      .set("Authorization", `Bearer ${superAdminToken}`)
      .attach("file", SAMPLE_IMAGE);
    expect(uploadRes.status).toBe(201);
    expect(uploadRes.body.imageUrl).toMatch(/^\/uploads\/campaigns\/.+\.webp$/);

    const staticRes = await request(app.getHttpServer()).get(uploadRes.body.imageUrl);
    expect(staticRes.status).toBe(200);
  });

  it("rechaza un archivo no-imagen con mimetype falsificado (422), pese al header", async () => {
    const campaign = await createCampaign();

    const uploadRes = await request(app.getHttpServer())
      .post(`/campaigns/${campaign.id}/image`)
      .set("Authorization", `Bearer ${superAdminToken}`)
      .attach("file", Buffer.from("esto no es una imagen"), { filename: "fake.png", contentType: "image/png" });

    expect(uploadRes.status).toBe(422);
  });

  it("rechaza una imagen que supera 2MB (413)", async () => {
    const campaign = await createCampaign();
    const oversized = Buffer.alloc(2 * 1024 * 1024 + 1, 1);

    const uploadRes = await request(app.getHttpServer())
      .post(`/campaigns/${campaign.id}/image`)
      .set("Authorization", `Bearer ${superAdminToken}`)
      .attach("file", oversized, { filename: "big.png", contentType: "image/png" });

    expect(uploadRes.status).toBe(413);
  });
});
