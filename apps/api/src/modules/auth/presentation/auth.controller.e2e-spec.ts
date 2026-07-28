import { Test } from "@nestjs/testing";
import { INestApplication } from "@nestjs/common";
import request from "supertest";
import { AppModule } from "../../../app.module";

describe("POST /auth/login (e2e)", () => {
  let app: INestApplication;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it("rechaza credenciales inexistentes (401)", async () => {
    const res = await request(app.getHttpServer())
      .post("/auth/login")
      .send({ email: "no-existe@verixc.local", password: "x" });
    expect(res.status).toBe(401);
  });
});
