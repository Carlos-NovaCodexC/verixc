import { Test } from "@nestjs/testing";
import { INestApplication, ValidationPipe } from "@nestjs/common";
import request from "supertest";
import { AppModule } from "../../../app.module";

describe("Rate limiting global y en auth (e2e)", () => {
  let app: INestApplication;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it("un endpoint público sin límite propio (catálogo) responde 429 al pasar el límite global", async () => {
    let last = 0;
    for (let i = 0; i < 130; i++) {
      last = (await request(app.getHttpServer()).get("/public/support-channel")).status;
      if (last === 429) break;
    }
    expect(last).toBe(429);
  });

  it("/health no se limita (lo usan los chequeos de uptime)", async () => {
    for (let i = 0; i < 130; i++) {
      const res = await request(app.getHttpServer()).get("/health");
      expect(res.status).toBe(200);
    }
  });

  it("/auth/2fa/enroll responde 429 al sexto intento", async () => {
    let status = 0;
    for (let i = 0; i < 6; i++) {
      status = (await request(app.getHttpServer()).post("/auth/2fa/enroll").send({ pendingAuthToken: "invalido" })).status;
    }
    expect(status).toBe(429);
  });

  it("/auth/password/change responde 429 al sexto intento", async () => {
    let status = 0;
    for (let i = 0; i < 6; i++) {
      status = (
        await request(app.getHttpServer())
          .post("/auth/password/change")
          .send({ pendingAuthToken: "invalido", newPassword: "x" })
      ).status;
    }
    expect(status).toBe(429);
  });
});
