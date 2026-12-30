import { Test } from "@nestjs/testing";
import { INestApplication, ValidationPipe } from "@nestjs/common";
import { PrismaClient } from "@prisma/client";
import { authenticator } from "otplib";
import cookieParser from "cookie-parser";
import request from "supertest";
import { AppModule } from "../src/app.module";
import { seedSuperAdmin } from "../prisma/seed-super-admin";

function extractRefreshTokenCookie(res: request.Response): string {
  const raw = res.headers["set-cookie"] as unknown as string[];
  const cookie = raw.find((c) => c.startsWith("refreshToken="));
  if (!cookie) throw new Error("no se encontró la cookie refreshToken en la respuesta");
  return cookie.split(";")[0];
}

describe("Flujo completo de autenticación (e2e)", () => {
  let app: INestApplication;
  let prisma: PrismaClient;
  const email = `full-flow-${Date.now()}@verixc.local`;
  const operatorEmail = `operador-full-flow-${Date.now()}@verixc.local`;
  let temporaryPassword: string;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    // El bootstrap real (src/main.ts) registra cookie-parser antes de escuchar peticiones;
    // debe replicarse aquí para que req.cookies exista en /auth/refresh y /auth/logout.
    app.use(cookieParser());
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    await app.init();
    prisma = new PrismaClient();

    const seeded = await seedSuperAdmin(prisma, email);
    temporaryPassword = seeded.temporaryPassword;
  });

  afterAll(async () => {
    // El schema no define onDelete: Cascade desde User hacia BackupCode/RefreshToken/StepUpToken,
    // así que hay que borrar las filas dependientes primero o deleteMany(User) viola la FK.
    const users = await prisma.user.findMany({ where: { email: { in: [email, operatorEmail] } } });
    const userIds = users.map((u) => u.id);
    if (userIds.length > 0) {
      await prisma.backupCode.deleteMany({ where: { userId: { in: userIds } } });
      await prisma.refreshToken.deleteMany({ where: { userId: { in: userIds } } });
      await prisma.stepUpToken.deleteMany({ where: { userId: { in: userIds } } });
    }
    // AuditLog es inmutable para la aplicación (sin FK), pero estos registros son de una
    // base de pruebas: se limpian aquí por usuario para no contaminar la DB compartida.
    if (userIds.length > 0) {
      await prisma.auditLog.deleteMany({
        where: { OR: [{ actorUserId: { in: userIds } }, { entityId: { in: userIds } }] },
      });
    }
    await prisma.user.deleteMany({ where: { email: { in: [email, operatorEmail] } } });
    await prisma.$disconnect();
    await app.close();
  });

  it("recorre login → cambio de contraseña → enrolamiento 2FA → sesión autenticada → refresh → detección de reuso", async () => {
    const loginRes = await request(app.getHttpServer()).post("/auth/login").send({ email, password: temporaryPassword });
    expect(loginRes.status).toBe(201);
    expect(loginRes.body.status).toBe("CHANGE_PASSWORD_REQUIRED");

    const changePasswordRes = await request(app.getHttpServer())
      .post("/auth/password/change")
      .send({ pendingAuthToken: loginRes.body.pendingAuthToken, newPassword: "unaContraseñaNuevaSegura2026" });
    expect(changePasswordRes.status).toBe(201);
    expect(changePasswordRes.body.status).toBe("TOTP_ENROLLMENT_REQUIRED");

    const enrollRes = await request(app.getHttpServer())
      .post("/auth/2fa/enroll")
      .send({ pendingAuthToken: changePasswordRes.body.pendingAuthToken });
    expect(enrollRes.status).toBe(201);
    expect(enrollRes.body.secret).toBeDefined();

    const validCode = authenticator.generate(enrollRes.body.secret);
    const confirmRes = await request(app.getHttpServer())
      .post("/auth/2fa/enroll/confirm")
      .send({ pendingAuthToken: changePasswordRes.body.pendingAuthToken, code: validCode });
    expect(confirmRes.status).toBe(201);
    expect(confirmRes.body.backupCodes).toHaveLength(10);
    expect(confirmRes.body.accessToken).toBeDefined();

    const firstRefreshCookie = extractRefreshTokenCookie(confirmRes);

    const protectedRes = await request(app.getHttpServer())
      .post("/users")
      .set("Authorization", `Bearer ${confirmRes.body.accessToken}`)
      .send({ email: operatorEmail });
    expect(protectedRes.status).toBe(201);

    const refreshRes = await request(app.getHttpServer()).post("/auth/refresh").set("Cookie", firstRefreshCookie);
    expect(refreshRes.status).toBe(201);
    expect(refreshRes.body.accessToken).toBeDefined();

    const reuseRes = await request(app.getHttpServer()).post("/auth/refresh").set("Cookie", firstRefreshCookie);
    expect(reuseRes.status).toBe(401);
  }, 20_000);

  it("un segundo login de la misma cuenta ya configurada exige solo el código 2FA", async () => {
    const secondLoginRes = await request(app.getHttpServer()).post("/auth/login").send({ email, password: "unaContraseñaNuevaSegura2026" });
    expect(secondLoginRes.status).toBe(201);
    expect(secondLoginRes.body.status).toBe("TOTP_VERIFICATION_REQUIRED");
  });

  it("bloquea el bypass de 2FA: un pendingAuthToken de VERIFY no puede reusarse contra /auth/2fa/enroll para sobreescribir el secreto TOTP de la víctima", async () => {
    // A1: la víctima (ya con 2FA activo por el test anterior) hace login normal y recibe
    // un pendingAuthToken de stage VERIFY (status TOTP_VERIFICATION_REQUIRED).
    const attackerLoginRes = await request(app.getHttpServer())
      .post("/auth/login")
      .send({ email, password: "unaContraseñaNuevaSegura2026" });
    expect(attackerLoginRes.status).toBe(201);
    expect(attackerLoginRes.body.status).toBe("TOTP_VERIFICATION_REQUIRED");
    const verifyStagePendingToken = attackerLoginRes.body.pendingAuthToken;
    expect(verifyStagePendingToken).toBeDefined();

    // A2: el atacante reutiliza ESE MISMO token (de stage VERIFY, no ENROLL) contra el
    // endpoint de enrolamiento para intentar sobreescribir el secreto TOTP de la víctima
    // sin haber probado conocer el secreto actual. Debe fallar con 401, nunca con 201.
    const attackEnrollRes = await request(app.getHttpServer())
      .post("/auth/2fa/enroll")
      .send({ pendingAuthToken: verifyStagePendingToken });
    expect(attackEnrollRes.status).toBe(401);

    // A3 (opcional pero recomendado): incluso si el atacante intentara confirmar el
    // enrolamiento con ese mismo contexto, también debe fallar.
    const attackConfirmRes = await request(app.getHttpServer())
      .post("/auth/2fa/enroll/confirm")
      .send({ pendingAuthToken: verifyStagePendingToken, code: "000000" });
    expect(attackConfirmRes.status).toBe(401);
  });
});
