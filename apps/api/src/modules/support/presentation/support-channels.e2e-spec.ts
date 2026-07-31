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

  it("flujo real: crea dos canales, activa uno, activar el otro desactiva atómicamente al primero", async () => {
    const first = await request(app.getHttpServer())
      .post("/support-channels").set("Authorization", `Bearer ${superAdminToken}`)
      .send({ type: "WHATSAPP", handle: "50688887777" });
    createdIds.push(first.body.id);
    const second = await request(app.getHttpServer())
      .post("/support-channels").set("Authorization", `Bearer ${superAdminToken}`)
      .send({ type: "TELEGRAM", handle: "verixc_soporte" });
    createdIds.push(second.body.id);

    await request(app.getHttpServer())
      .patch(`/support-channels/${first.body.id}`).set("Authorization", `Bearer ${superAdminToken}`)
      .send({ isActive: true });
    const activateSecond = await request(app.getHttpServer())
      .patch(`/support-channels/${second.body.id}`).set("Authorization", `Bearer ${superAdminToken}`)
      .send({ isActive: true });

    expect(activateSecond.body.isActive).toBe(true);
    const listRes = await request(app.getHttpServer())
      .get("/support-channels").set("Authorization", `Bearer ${superAdminToken}`);
    const activeOnes = listRes.body.filter((c: { isActive: boolean }) => c.isActive);
    expect(activeOnes).toHaveLength(1);
    expect(activeOnes[0].id).toBe(second.body.id);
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

  it("GET /public/support-channel devuelve null sin canal activo, y el link correcto cuando hay uno activo", async () => {
    // El test "flujo real" anterior deja un canal activo sin desactivarlo — a diferencia del test
    // del plan, este no puede asumir aislamiento: primero desactiva cualquier canal que haya quedado
    // activo de un test previo en este mismo archivo, para que la aserción "null" sea real.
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
    expect(before.body).toBeNull();

    const created = await request(app.getHttpServer())
      .post("/support-channels").set("Authorization", `Bearer ${superAdminToken}`)
      .send({ type: "WHATSAPP", handle: "50677776666" });
    createdIds.push(created.body.id);
    await request(app.getHttpServer())
      .patch(`/support-channels/${created.body.id}`).set("Authorization", `Bearer ${superAdminToken}`)
      .send({ isActive: true });

    const after = await request(app.getHttpServer()).get("/public/support-channel");
    expect(after.status).toBe(200);
    expect(after.body).toEqual({ type: "WHATSAPP", handle: "50677776666", link: "https://wa.me/50677776666" });
  });
});
