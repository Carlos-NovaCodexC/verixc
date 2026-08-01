import { Test } from "@nestjs/testing";
import { INestApplication, ValidationPipe } from "@nestjs/common";
import request from "supertest";
import { Role } from "@verixc/shared";
import { AppModule } from "../../../app.module";
import { AccessTokenService } from "../../auth/infrastructure/access-token.service";
import { PrismaService } from "../../../core/prisma/prisma.service";

describe("SupportChannelsController (e2e)", () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let superAdminToken: string;
  let operatorToken: string;
  const createdIds: string[] = [];

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    await app.init();
    const accessTokenService = moduleRef.get(AccessTokenService);
    prisma = moduleRef.get(PrismaService);
    superAdminToken = accessTokenService.sign({ sub: "super-admin-1", role: Role.SUPER_ADMIN });
    operatorToken = accessTokenService.sign({ sub: "operator-1", role: Role.OPERATOR });
  });

  afterAll(async () => {
    await prisma.supportChannel.deleteMany({ where: { id: { in: createdIds } } }).catch(() => undefined);
    await app.close();
  });

  it("403 para Operador en POST /support-channels", async () => {
    const res = await request(app.getHttpServer())
      .post("/support-channels")
      .set("Authorization", `Bearer ${operatorToken}`)
      .send({ type: "WHATSAPP", handle: "50688887777" });
    expect(res.status).toBe(403);
  });

  it("flujo real: crea dos canales, activa ambos, los dos quedan activos simultáneamente", async () => {
    const first = await request(app.getHttpServer())
      .post("/support-channels").set("Authorization", `Bearer ${superAdminToken}`)
      .send({ type: "WHATSAPP", handle: "50688887777" });
    createdIds.push(first.body.id);
    const second = await request(app.getHttpServer())
      .post("/support-channels").set("Authorization", `Bearer ${superAdminToken}`)
      .send({ type: "TELEGRAM", handle: "verixc_soporte" });
    createdIds.push(second.body.id);

    const activateFirst = await request(app.getHttpServer())
      .patch(`/support-channels/${first.body.id}`).set("Authorization", `Bearer ${superAdminToken}`)
      .send({ isActive: true });
    const activateSecond = await request(app.getHttpServer())
      .patch(`/support-channels/${second.body.id}`).set("Authorization", `Bearer ${superAdminToken}`)
      .send({ isActive: true });

    expect(activateFirst.body.isActive).toBe(true);
    expect(activateSecond.body.isActive).toBe(true);
    const listRes = await request(app.getHttpServer())
      .get("/support-channels").set("Authorization", `Bearer ${superAdminToken}`);
    const activeIds = listRes.body.filter((c: { isActive: boolean }) => c.isActive).map((c: { id: string }) => c.id);
    expect(activeIds).toEqual(expect.arrayContaining([first.body.id, second.body.id]));

    // Limpieza: desactivar ambos para no dejar contaminación para el siguiente test de este archivo.
    await request(app.getHttpServer())
      .patch(`/support-channels/${first.body.id}`).set("Authorization", `Bearer ${superAdminToken}`)
      .send({ isActive: false });
    await request(app.getHttpServer())
      .patch(`/support-channels/${second.body.id}`).set("Authorization", `Bearer ${superAdminToken}`)
      .send({ isActive: false });
  });

  it("DELETE /support-channels/:id elimina el canal", async () => {
    const created = await request(app.getHttpServer())
      .post("/support-channels").set("Authorization", `Bearer ${superAdminToken}`)
      .send({ type: "WHATSAPP", handle: "50611112222" });

    const res = await request(app.getHttpServer())
      .delete(`/support-channels/${created.body.id}`).set("Authorization", `Bearer ${superAdminToken}`);

    expect(res.status).toBe(200);
    const listRes = await request(app.getHttpServer())
      .get("/support-channels").set("Authorization", `Bearer ${superAdminToken}`);
    expect(listRes.body.map((c: { id: string }) => c.id)).not.toContain(created.body.id);
  });

  it("GET /public/support-channel devuelve [] sin canales activos, y uno por cada canal activo — pueden ser varios a la vez", async () => {
    // Aísla este test de cualquier canal que haya quedado activo de un test previo en este archivo.
    const currentlyActive = (await request(app.getHttpServer())
      .get("/support-channels").set("Authorization", `Bearer ${superAdminToken}`))
      .body.filter((c: { isActive: boolean }) => c.isActive);
    for (const channel of currentlyActive) {
      await request(app.getHttpServer())
        .patch(`/support-channels/${channel.id}`).set("Authorization", `Bearer ${superAdminToken}`)
        .send({ isActive: false });
    }

    const before = await request(app.getHttpServer()).get("/public/support-channel");
    expect(before.status).toBe(200);
    expect(before.body).toEqual([]);

    const whatsapp = await request(app.getHttpServer())
      .post("/support-channels").set("Authorization", `Bearer ${superAdminToken}`)
      .send({ type: "WHATSAPP", handle: "50677776666" });
    createdIds.push(whatsapp.body.id);
    await request(app.getHttpServer())
      .patch(`/support-channels/${whatsapp.body.id}`).set("Authorization", `Bearer ${superAdminToken}`)
      .send({ isActive: true });

    const afterOne = await request(app.getHttpServer()).get("/public/support-channel");
    expect(afterOne.status).toBe(200);
    expect(afterOne.body).toEqual([{ type: "WHATSAPP", handle: "50677776666", link: "https://wa.me/50677776666" }]);

    const telegram = await request(app.getHttpServer())
      .post("/support-channels").set("Authorization", `Bearer ${superAdminToken}`)
      .send({ type: "TELEGRAM", handle: "verixc_soporte_e2e" });
    createdIds.push(telegram.body.id);
    await request(app.getHttpServer())
      .patch(`/support-channels/${telegram.body.id}`).set("Authorization", `Bearer ${superAdminToken}`)
      .send({ isActive: true });

    const afterBoth = await request(app.getHttpServer()).get("/public/support-channel");
    expect(afterBoth.status).toBe(200);
    expect(afterBoth.body).toEqual(expect.arrayContaining([
      { type: "WHATSAPP", handle: "50677776666", link: "https://wa.me/50677776666" },
      { type: "TELEGRAM", handle: "verixc_soporte_e2e", link: "https://t.me/verixc_soporte_e2e" },
    ]));
    expect(afterBoth.body).toHaveLength(2);
  });
});
